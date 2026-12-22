import { NextResponse } from 'next/server';
import { db } from '@/prisma/db';
import {
  formatPaymentReference,
  getCurrentQuotaMonth,
  SUBSCRIPTION_AMOUNT_INR,
} from '@/lib/webhook-signature';

export const dynamic = 'force-dynamic';

export async function GET() {
  const currentMonth = getCurrentQuotaMonth();

  try {
    const [services, providers, leads, assignments, payments] = await Promise.all([
      db.orm.public.Service.orderBy((s) => s.id.asc()).all(),
      db.orm.public.Provider.orderBy((p) => p.id.asc()).all(),
      db.orm.public.Lead.orderBy((l) => l.createdAt.desc()).all(),
      db.orm.public.Assignment.orderBy((a) => a.providerId.asc()).all(),
      db.orm.public.Payment.orderBy((p) => p.createdAt.desc()).all(),
    ]);

    const serviceNameById = new Map(services.map((s) => [s.id, s.name]));
    const providerNameById = new Map(providers.map((p) => [p.id, p.name]));

    const providersByLeadId = new Map<number, { id: number; name: string }[]>();
    for (const assignment of assignments) {
      const list = providersByLeadId.get(assignment.leadId) ?? [];
      list.push({
        id: assignment.providerId,
        name: providerNameById.get(assignment.providerId) ?? `Provider ${assignment.providerId}`,
      });
      providersByLeadId.set(assignment.leadId, list);
    }

    const providerRows = providers.map((provider) => {
      const effectiveUsed = provider.quotaMonth === currentMonth ? provider.used : 0;
      const remaining = Math.max(0, provider.monthlyQuota - effectiveUsed);
      return {
        id: provider.id,
        name: provider.name,
        active: provider.active,
        monthlyQuota: provider.monthlyQuota,
        quotaMonth: currentMonth,
        used: effectiveUsed,
        remaining,
      };
    });

    const leadRows = leads.map((lead) => ({
      id: lead.id,
      name: lead.name,
      mobile: lead.mobile,
      city: lead.city,
      serviceId: lead.serviceId,
      serviceName: serviceNameById.get(lead.serviceId) ?? `Service ${lead.serviceId}`,
      status: lead.status,
      pendingReason: lead.pendingReason,
      createdAt:
        lead.createdAt instanceof Date ? lead.createdAt.toISOString() : String(lead.createdAt),
      providers: providersByLeadId.get(lead.id) ?? [],
    }));

    const paymentRows = payments.map((payment) => ({
      id: payment.id,
      reference: formatPaymentReference(payment.id),
      providerId: payment.providerId,
      providerName: providerNameById.get(payment.providerId) ?? `Provider ${payment.providerId}`,
      amount: SUBSCRIPTION_AMOUNT_INR,
      status: payment.status,
      createdAt:
        payment.createdAt instanceof Date
          ? payment.createdAt.toISOString()
          : String(payment.createdAt),
      processedAt:
        payment.processedAt instanceof Date
          ? payment.processedAt.toISOString()
          : payment.processedAt
            ? String(payment.processedAt)
            : null,
    }));

    return NextResponse.json(
      {
        updatedAt: new Date().toISOString(),
        quotaMonth: currentMonth,
        services,
        providers: providerRows,
        leads: leadRows,
        payments: paymentRows,
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      },
    );
  } catch (error) {
    console.error('GET /api/dashboard failed:', error);
    return NextResponse.json(
      { error: 'Unable to load dashboard data.' },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  }
}
