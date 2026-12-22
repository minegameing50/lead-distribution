import type { db } from '@/prisma/db';
import { getCurrentQuotaMonth } from './webhook-signature';

type ServiceRule = {
  readonly fixedProviderIds: readonly number[];
  readonly rotationCount: number;
};

export const SERVICE_RULES: Record<number, ServiceRule> = {
  1: { fixedProviderIds: [1], rotationCount: 2 },
  2: { fixedProviderIds: [5], rotationCount: 2 },
  3: { fixedProviderIds: [1, 4], rotationCount: 1 },
};

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

type ProviderRow = {
  id: number;
  name: string;
  active: boolean;
  monthlyQuota: number;
  quotaMonth: string;
  used: number;
};

export type SelectionResult =
  | {
      kind: 'pending';
      pendingReason: string;
    }
  | {
      kind: 'ready';
      selectedProviders: ProviderRow[];
      nextCursor: number;
    };

export function getEffectiveUsed(
  provider: { used: number; quotaMonth: string },
  currentMonth: string,
): number {
  return provider.quotaMonth === currentMonth ? provider.used : 0;
}

export async function selectProvidersForService(
  tx: DbTransaction,
  serviceId: number,
  currentMonth: string = getCurrentQuotaMonth(),
): Promise<SelectionResult> {
  const rule = SERVICE_RULES[serviceId];
  if (!rule) {
    return {
      kind: 'pending',
      pendingReason: `No distribution rule configured for service ${serviceId}.`,
    };
  }

  const mappings = await tx.orm.public.ProviderService.where({ serviceId }).all();
  const mappedProviderIds = Array.from(new Set(mappings.map((m) => m.providerId))).sort(
    (a, b) => a - b,
  );

  if (mappedProviderIds.length === 0) {
    return {
      kind: 'pending',
      pendingReason: `No providers are mapped to service ${serviceId}.`,
    };
  }

  // Ensure a Rotation row exists, then lock it so concurrent requests serialize per service.
  await tx.orm.public.Rotation.upsert({
    create: { serviceId, cursor: 0 },
    update: {},
    conflictOn: { serviceId },
  });

  const rotation = await tx.orm.public.Rotation.where({ serviceId }).forUpdate().first();
  const currentCursor = rotation?.cursor ?? 0;

  // Lock mapped providers in ascending ID order to avoid deadlocks across services.
  const providers = await tx.orm.public.Provider
    .where((p) => p.id.in(mappedProviderIds))
    .orderBy((p) => p.id.asc())
    .forUpdate()
    .all();

  const providerById = new Map(providers.map((p) => [p.id, p]));

  const unavailableFixedIds: number[] = [];
  const fixedProviders: ProviderRow[] = [];

  for (const fixedId of rule.fixedProviderIds) {
    const provider = providerById.get(fixedId);
    if (!provider) {
      unavailableFixedIds.push(fixedId);
      continue;
    }
    const effectiveUsed = getEffectiveUsed(provider, currentMonth);
    if (!provider.active || effectiveUsed >= provider.monthlyQuota) {
      unavailableFixedIds.push(fixedId);
      continue;
    }
    fixedProviders.push(provider);
  }

  if (unavailableFixedIds.length > 0) {
    return {
      kind: 'pending',
      pendingReason: `Mandatory provider(s) unavailable (inactive, quota full, or unmapped): ${unavailableFixedIds.join(', ')}.`,
    };
  }

  const fixedIdSet = new Set(rule.fixedProviderIds);
  const rotationPool = providers.filter((p) => !fixedIdSet.has(p.id));

  const pickedRotation: ProviderRow[] = [];
  let nextCursor = currentCursor;

  if (rotationPool.length > 0 && rule.rotationCount > 0) {
    const start = ((currentCursor % rotationPool.length) + rotationPool.length) % rotationPool.length;
    for (
      let offset = 0;
      offset < rotationPool.length && pickedRotation.length < rule.rotationCount;
      offset++
    ) {
      const index = (start + offset) % rotationPool.length;
      const candidate = rotationPool[index];
      const effectiveUsed = getEffectiveUsed(candidate, currentMonth);
      if (candidate.active && effectiveUsed < candidate.monthlyQuota) {
        pickedRotation.push(candidate);
        nextCursor = (index + 1) % rotationPool.length;
      }
    }
  }

  if (pickedRotation.length < rule.rotationCount) {
    return {
      kind: 'pending',
      pendingReason: `Insufficient eligible rotation providers: required ${rule.rotationCount}, available ${pickedRotation.length}.`,
    };
  }

  return {
    kind: 'ready',
    selectedProviders: [...fixedProviders, ...pickedRotation],
    nextCursor,
  };
}

export async function applyAssignments(
  tx: DbTransaction,
  leadId: number,
  serviceId: number,
  selectedProviders: ProviderRow[],
  nextCursor: number,
  currentMonth: string = getCurrentQuotaMonth(),
) {
  const assignments = await tx.orm.public.Assignment.createAll(
    selectedProviders.map((provider) => ({
      leadId,
      providerId: provider.id,
    })),
  );

  for (const provider of selectedProviders) {
    const effectiveUsed = getEffectiveUsed(provider, currentMonth);
    await tx.orm.public.Provider.where({ id: provider.id }).updateFirst({
      used: effectiveUsed + 1,
      quotaMonth: currentMonth,
    });
  }

  await tx.orm.public.Rotation.where({ serviceId }).updateFirst({
    cursor: nextCursor,
  });

  return assignments;
}
