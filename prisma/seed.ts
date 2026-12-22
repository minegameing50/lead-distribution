import { db } from './db';

const services = [
  { id: 1, name: 'Service 1' },
  { id: 2, name: 'Service 2' },
  { id: 3, name: 'Service 3' },
];

const quotaMonth = new Date().toISOString().slice(0, 7);

const providers = Array.from({ length: 8 }, (_, index) => {
  const id = index + 1;
  return {
    id,
    name: `Provider ${id}`,
    active: true,
    monthlyQuota: 10,
    quotaMonth,
    used: 0,
  };
});

const providerServiceMappings = providers.flatMap(({ id: providerId }) => {
  const serviceIds = providerId <= 4 ? [1, 3] : [2, 3];
  return serviceIds.map((serviceId) => ({
    providerId,
    serviceId,
  }));
});

async function main() {
  for (const service of services) {
    await db.orm.public.Service.upsert({
      create: service,
      update: { name: service.name },
    });
  }

  for (const provider of providers) {
    await db.orm.public.Provider.upsert({
      create: provider,
      update: {
        name: provider.name,
        monthlyQuota: provider.monthlyQuota,
        quotaMonth: provider.quotaMonth,
      },
    });
  }

  await db.orm.public.ProviderService.createAll(providerServiceMappings, {
    onConflict: 'skip',
    conflictOn: ['providerId', 'serviceId'],
  });

  console.log(
    `Seeded ${services.length} services, ${providers.length} providers (quotaMonth=${quotaMonth}, monthlyQuota=10), and ${providerServiceMappings.length} provider-service mappings.`,
  );
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.close();
  });
