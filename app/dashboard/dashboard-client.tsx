'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type ServiceItem = {
  id: number;
  name: string;
};

type ProviderItem = {
  id: number;
  name: string;
  active: boolean;
  monthlyQuota: number;
  quotaMonth: string;
  used: number;
  remaining: number;
};

type LeadItem = {
  id: number;
  name: string;
  mobile: string;
  city: string;
  serviceId: number;
  serviceName: string;
  status: string;
  pendingReason: string | null;
  createdAt: string;
  providers: { id: number; name: string }[];
};

type PaymentItem = {
  id: number;
  reference: string;
  providerId: number;
  providerName: string;
  amount: number;
  status: string;
  createdAt: string;
  processedAt: string | null;
};

type DashboardPayload = {
  updatedAt: string;
  quotaMonth: string;
  services: ServiceItem[];
  providers: ProviderItem[];
  leads: LeadItem[];
  payments: PaymentItem[];
};

type PaymentNotice = {
  type: 'success' | 'warning' | 'error';
  text: string;
  reference?: string;
} | null;

const REFRESH_INTERVAL_MS = 3000;
const SUBSCRIPTION_AMOUNT = 999;

function formatTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function getPaymentStatusClasses(status: string): string {
  if (status === 'SUCCESS') {
    return 'border-green-200 bg-green-50 text-green-700';
  }
  if (status === 'FAILED') {
    return 'border-red-200 bg-red-50 text-red-700';
  }
  return 'border-amber-200 bg-amber-50 text-amber-800';
}

export default function DashboardClient() {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedServiceId, setSelectedServiceId] = useState<string>('all');

  const [subscribingProviderId, setSubscribingProviderId] = useState<number | null>(null);
  const [activePaymentId, setActivePaymentId] = useState<number | null>(null);
  const [testingActionKey, setTestingActionKey] = useState<string | null>(null);
  const [paymentNotice, setPaymentNotice] = useState<PaymentNotice>(null);

  const [testProviderId, setTestProviderId] = useState<number | null>(null);
  const [testControlAction, setTestControlAction] = useState<string | null>(null);
  const [testControlNotice, setTestControlNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [retryingLeadId, setRetryingLeadId] = useState<number | null>(null);
  const [retryNotice, setRetryNotice] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  const inFlightRef = useRef(false);
  const cancelledRef = useRef(false);

  const fetchDashboard = useCallback(async (signal?: AbortSignal) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;

    try {
      const response = await fetch('/api/dashboard', {
        cache: 'no-store',
        signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const payload = (await response.json()) as DashboardPayload;
      if (!cancelledRef.current) {
        setData(payload);
        setError(null);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (!cancelledRef.current) {
        setError('Unable to refresh dashboard data. Retrying every 3 seconds.');
      }
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    cancelledRef.current = false;
    const activeController = new AbortController();

    const loadInitial = async () => {
      await fetchDashboard(activeController.signal);
    };

    const initialTimerId = window.setTimeout(() => {
      void loadInitial();
    }, 0);

    const intervalId = window.setInterval(() => {
      void fetchDashboard();
    }, REFRESH_INTERVAL_MS);

    return () => {
      cancelledRef.current = true;
      window.clearTimeout(initialTimerId);
      window.clearInterval(intervalId);
      activeController.abort();
    };
  }, [fetchDashboard]);

  async function handleSubscribe(providerId: number) {
    if (subscribingProviderId !== null) return;
    setSubscribingProviderId(providerId);
    setPaymentNotice(null);

    try {
      const response = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId }),
      });

      const payload = (await response.json()) as {
        payment?: PaymentItem;
        error?: string;
      };

      if (!response.ok || !payload.payment) {
        setPaymentNotice({
          type: 'error',
          text: payload.error ?? 'Unable to create pending payment.',
        });
        return;
      }

      setActivePaymentId(payload.payment.id);
      setPaymentNotice({
        type: 'warning',
        reference: payload.payment.reference,
        text: `Pending payment ${payload.payment.reference} created for ${payload.payment.providerName} (₹${payload.payment.amount}). Choose Payment Success or Payment Fail to test.`,
      });
      await fetchDashboard();
    } catch {
      setPaymentNotice({
        type: 'error',
        text: 'Unable to create payment right now. Please try again.',
      });
    } finally {
      setSubscribingProviderId(null);
    }
  }

  async function handleTestWebhook(payment: PaymentItem, outcome: 'SUCCESS' | 'FAILED') {
    const actionKey = `${payment.id}:${outcome}`;
    if (testingActionKey !== null) return;
    setTestingActionKey(actionKey);
    setActivePaymentId(payment.id);

    try {
      const response = await fetch('/api/payments/test-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentId: payment.id, outcome }),
      });

      const payload = (await response.json()) as {
        alreadyProcessed?: boolean;
        outcome?: string;
        message?: string;
        error?: string;
      };

      if (!response.ok) {
        setPaymentNotice({
          type: 'error',
          reference: payment.reference,
          text: payload.error ?? 'Webhook verification failed. Payment was stopped.',
        });
        return;
      }

      if (payload.alreadyProcessed) {
        setPaymentNotice({
          type: 'warning',
          reference: payment.reference,
          text: payload.message ?? 'This payment has already been processed. Quota was not changed.',
        });
      } else if (payload.outcome === 'SUCCESS') {
        setPaymentNotice({
          type: 'success',
          reference: payment.reference,
          text:
            payload.message ??
            'Payment verified and succeeded. Provider quota reset to 10 (used: 0).',
        });
      } else {
        setPaymentNotice({
          type: 'error',
          reference: payment.reference,
          text: payload.message ?? 'Payment marked as failed. Provider quota was not changed.',
        });
      }

      await fetchDashboard();
    } catch {
      setPaymentNotice({
        type: 'error',
        reference: payment.reference,
        text: 'Unable to trigger test webhook right now. Please try again.',
      });
    } finally {
      setTestingActionKey(null);
    }
  }

  async function handleTestControl(
    providerId: number,
    action: 'set_inactive' | 'set_active' | 'fill_quota' | 'reset_quota',
  ) {
    if (testControlAction !== null) return;
    setTestControlAction(action);
    setTestControlNotice(null);

    try {
      const response = await fetch('/api/providers/test-controls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId, action }),
      });

      const payload = (await response.json()) as {
        message?: string;
        error?: string;
      };

      if (!response.ok) {
        setTestControlNotice({
          type: 'error',
          text: payload.error ?? 'Unable to update provider.',
        });
        return;
      }

      setTestControlNotice({
        type: 'success',
        text: payload.message ?? 'Provider updated.',
      });
      await fetchDashboard();
    } catch {
      setTestControlNotice({
        type: 'error',
        text: 'Unable to update provider right now. Please try again.',
      });
    } finally {
      setTestControlAction(null);
    }
  }

  async function handleRetryAssignment(lead: LeadItem) {
    if (retryingLeadId !== null) return;
    setRetryingLeadId(lead.id);
    setRetryNotice(null);

    try {
      const response = await fetch(`/api/leads/${lead.id}/retry`, {
        method: 'POST',
      });

      const payload = (await response.json()) as {
        assigned?: boolean;
        message?: string;
        error?: string;
      };

      if (!response.ok) {
        setRetryNotice({
          type: 'error',
          text: payload.error ?? 'Unable to retry assignment.',
        });
        await fetchDashboard();
        return;
      }

      if (payload.assigned) {
        setRetryNotice({
          type: 'success',
          text: payload.message ?? `${lead.name} has been assigned.`,
        });
      } else {
        setRetryNotice({
          type: 'warning',
          text: payload.message ?? `${lead.name} is still pending.`,
        });
      }

      await fetchDashboard();
    } catch {
      setRetryNotice({
        type: 'error',
        text: 'Unable to retry assignment right now. Please try again.',
      });
    } finally {
      setRetryingLeadId(null);
    }
  }

  const selectedTestProvider = useMemo(() => {
    const providers = data?.providers ?? [];
    if (providers.length === 0) return null;
    if (testProviderId !== null) {
      return providers.find((provider) => provider.id === testProviderId) ?? providers[0];
    }
    return providers[0];
  }, [data?.providers, testProviderId]);

  const activePayment = useMemo(() => {
    const payments = data?.payments ?? [];
    if (activePaymentId !== null) {
      return payments.find((payment) => payment.id === activePaymentId) ?? null;
    }
    return payments[0] ?? null;
  }, [data?.payments, activePaymentId]);

  const filteredLeads = useMemo(() => {
    const leads = data?.leads ?? [];
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const filterServiceId =
      selectedServiceId === 'all' ? null : Number(selectedServiceId);

    return leads.filter((lead) => {
      if (filterServiceId !== null && lead.serviceId !== filterServiceId) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        lead.name.toLowerCase().includes(normalizedQuery) ||
        lead.mobile.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [data?.leads, searchQuery, selectedServiceId]);

  const pendingLeads = useMemo(
    () => filteredLeads.filter((lead) => lead.status === 'PENDING'),
    [filteredLeads],
  );

  const assignedLeads = useMemo(
    () => filteredLeads.filter((lead) => lead.status !== 'PENDING'),
    [filteredLeads],
  );

  const hasActiveFilter =
    searchQuery.trim().length > 0 || selectedServiceId !== 'all';

  return (
    <main className="min-h-screen w-full bg-gray-100 px-4 py-8 text-gray-900 sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-6xl space-y-6">
        <header className="flex flex-col gap-2">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
                Dashboard
              </h1>
              <p className="mt-1 text-sm text-gray-600">
                Provider quotas and incoming service leads.
              </p>
            </div>
            <Link
              href="/"
              className="shrink-0 rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 transition-colors hover:border-gray-400 hover:bg-gray-50 hover:text-gray-900"
            >
              Form
            </Link>
          </div>
          <div className="flex items-center gap-2 text-xs text-gray-600 sm:justify-end">
            <span
              className={`h-2 w-2 rounded-full ${
                error ? 'bg-red-500' : 'bg-green-600'
              }`}
              aria-hidden="true"
            />
            <span>
              Auto-refreshes every 3s
              {data?.updatedAt ? ` · Updated ${formatTime(data.updatedAt)}` : ''}
            </span>
          </div>
        </header>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
          >
            {error}
          </div>
        )}

        <section aria-labelledby="providers-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2
              id="providers-heading"
              className="text-base font-semibold text-gray-900"
            >
              Providers
            </h2>
            {data?.quotaMonth && (
              <span className="text-xs text-gray-500">
                Month: {data.quotaMonth}
              </span>
            )}
          </div>

          {!data ? (
            <div className="rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-500">
              Loading providers...
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {data.providers.map((provider) => {
                const percentUsed =
                  provider.monthlyQuota > 0
                    ? Math.min(100, Math.round((provider.used / provider.monthlyQuota) * 100))
                    : 0;
                const isFull = provider.remaining === 0;
                const isSubscribing = subscribingProviderId === provider.id;

                return (
                  <article
                    key={provider.id}
                    className="rounded-xl border border-gray-200 bg-white p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-gray-900">
                        {provider.name}
                      </h3>
                      {!provider.active ? (
                        <span className="rounded-full border border-gray-200 bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
                          Inactive
                        </span>
                      ) : isFull ? (
                        <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                          Full
                        </span>
                      ) : (
                        <span className="rounded-full border border-green-200 bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
                          Active
                        </span>
                      )}
                    </div>

                    <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-lg bg-gray-50 px-2 py-2">
                        <dt className="text-[11px] font-medium text-gray-500">
                          Quota
                        </dt>
                        <dd className="mt-0.5 text-base font-semibold text-gray-900">
                          {provider.monthlyQuota}
                        </dd>
                      </div>
                      <div className="rounded-lg bg-gray-50 px-2 py-2">
                        <dt className="text-[11px] font-medium text-gray-500">
                          Used
                        </dt>
                        <dd className="mt-0.5 text-base font-semibold text-gray-900">
                          {provider.used}
                        </dd>
                      </div>
                      <div className="rounded-lg bg-gray-50 px-2 py-2">
                        <dt className="text-[11px] font-medium text-gray-500">
                          Left
                        </dt>
                        <dd
                          className={`mt-0.5 text-base font-semibold ${
                            isFull ? 'text-red-700' : 'text-blue-900'
                          }`}
                        >
                          {provider.remaining}
                        </dd>
                      </div>
                    </dl>

                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-gray-200">
                      <div
                        className={`h-full rounded-full transition-all ${
                          isFull
                            ? 'bg-red-600'
                            : percentUsed >= 80
                              ? 'bg-amber-500'
                              : 'bg-blue-900'
                        }`}
                        style={{ width: `${percentUsed}%` }}
                      />
                    </div>

                    <button
                      type="button"
                      disabled={subscribingProviderId !== null}
                      onClick={() => void handleSubscribe(provider.id)}
                      className="mt-4 w-full rounded-lg bg-blue-900 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-950 focus:outline-none focus:ring-2 focus:ring-blue-900/30 disabled:cursor-not-allowed disabled:bg-blue-900/60"
                    >
                      {isSubscribing
                        ? 'Creating payment...'
                        : `Subscribe · ₹${SUBSCRIPTION_AMOUNT}`}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {data && data.providers.length > 0 && selectedTestProvider && (
          <section
            aria-labelledby="test-controls-heading"
            className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5"
          >
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2
                  id="test-controls-heading"
                  className="text-base font-semibold text-gray-900"
                >
                  Test Controls
                </h2>
                <p className="mt-0.5 text-xs text-gray-600">
                  Mark a provider inactive or fill its quota to test pending leads.
                </p>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-end">
                <div>
                  <label
                    htmlFor="test-provider-select"
                    className="mb-1 block text-xs font-medium text-gray-700"
                  >
                    Provider
                  </label>
                  <select
                    id="test-provider-select"
                    value={selectedTestProvider.id}
                    onChange={(event) => {
                      setTestProviderId(Number(event.target.value));
                      setTestControlNotice(null);
                    }}
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/20 sm:w-56"
                  >
                    {data.providers.map((provider) => (
                      <option key={provider.id} value={provider.id}>
                        {provider.name} ({provider.active ? 'Active' : 'Inactive'} · {provider.used}/
                        {provider.monthlyQuota})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap gap-2">
                  {selectedTestProvider.active ? (
                    <button
                      type="button"
                      disabled={testControlAction !== null}
                      onClick={() =>
                        void handleTestControl(selectedTestProvider.id, 'set_inactive')
                      }
                      className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {testControlAction === 'set_inactive' ? 'Updating...' : 'Mark Inactive'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={testControlAction !== null}
                      onClick={() =>
                        void handleTestControl(selectedTestProvider.id, 'set_active')
                      }
                      className="rounded-lg border border-green-300 bg-green-50 px-3.5 py-2 text-xs font-semibold text-green-800 transition-colors hover:bg-green-100 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {testControlAction === 'set_active' ? 'Updating...' : 'Mark Active'}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={
                      testControlAction !== null ||
                      selectedTestProvider.used >= selectedTestProvider.monthlyQuota
                    }
                    onClick={() =>
                      void handleTestControl(selectedTestProvider.id, 'fill_quota')
                    }
                    className="rounded-lg border border-red-300 bg-white px-3.5 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {testControlAction === 'fill_quota'
                      ? 'Updating...'
                      : `Fill Quota (${selectedTestProvider.monthlyQuota}/${selectedTestProvider.monthlyQuota})`}
                  </button>

                  <button
                    type="button"
                    disabled={
                      testControlAction !== null || selectedTestProvider.used === 0
                    }
                    onClick={() =>
                      void handleTestControl(selectedTestProvider.id, 'reset_quota')
                    }
                    className="rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {testControlAction === 'reset_quota' ? 'Updating...' : 'Reset Quota'}
                  </button>
                </div>
              </div>
            </div>

            {testControlNotice && (
              <div
                role={testControlNotice.type === 'error' ? 'alert' : 'status'}
                className={`mt-3 rounded-lg border px-3.5 py-2 text-xs font-medium ${
                  testControlNotice.type === 'success'
                    ? 'border-green-200 bg-green-50 text-green-800'
                    : 'border-red-200 bg-red-50 text-red-800'
                }`}
              >
                {testControlNotice.text}
              </div>
            )}
          </section>
        )}

        {(activePayment || paymentNotice || (data?.payments.length ?? 0) > 0) && (
          <section
            aria-labelledby="payments-heading"
            className="overflow-hidden rounded-xl border border-gray-200 bg-white"
          >
            <div className="flex items-center justify-between border-b border-gray-200 px-5 py-3.5">
              <h2
                id="payments-heading"
                className="text-base font-semibold text-gray-900"
              >
                Subscription Payments
              </h2>
              <span className="rounded-full border border-gray-200 bg-gray-50 px-2.5 py-0.5 text-xs font-medium text-gray-700">
                {data?.payments.length ?? 0}
              </span>
            </div>

            {paymentNotice && (
              <div
                role={paymentNotice.type === 'error' ? 'alert' : 'status'}
                className={`mx-5 mt-4 rounded-lg border px-4 py-3 text-sm font-medium ${
                  paymentNotice.type === 'success'
                    ? 'border-green-200 bg-green-50 text-green-800'
                    : paymentNotice.type === 'warning'
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : 'border-red-200 bg-red-50 text-red-800'
                }`}
              >
                {paymentNotice.text}
              </div>
            )}

            {activePayment && (
              <div className="m-5 rounded-lg border border-gray-200 bg-gray-50 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-gray-900">
                        {activePayment.reference}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-xs font-medium ${getPaymentStatusClasses(
                          activePayment.status,
                        )}`}
                      >
                        {activePayment.status}
                      </span>
                    </div>
                    <p className="text-sm text-gray-700">
                      {activePayment.providerName} · ₹{activePayment.amount}
                    </p>
                  </div>

                  {activePayment.status === 'PENDING' && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={testingActionKey !== null}
                        onClick={() => void handleTestWebhook(activePayment, 'SUCCESS')}
                        className="rounded-lg bg-green-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-green-800 focus:outline-none focus:ring-2 focus:ring-green-700/30 disabled:cursor-not-allowed disabled:bg-green-700/60"
                      >
                        {testingActionKey === `${activePayment.id}:SUCCESS`
                          ? 'Processing...'
                          : 'Payment Success'}
                      </button>
                      <button
                        type="button"
                        disabled={testingActionKey !== null}
                        onClick={() => void handleTestWebhook(activePayment, 'FAILED')}
                        className="rounded-lg border border-red-300 bg-white px-3.5 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 focus:outline-none focus:ring-2 focus:ring-red-600/20 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {testingActionKey === `${activePayment.id}:FAILED`
                          ? 'Processing...'
                          : 'Payment Fail'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {data && data.payments.length > 0 && (
              <div className="overflow-x-auto border-t border-gray-100">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="border-b border-gray-200 bg-gray-50 text-xs font-medium text-gray-600">
                    <tr>
                      <th className="px-5 py-2.5">Payment ID</th>
                      <th className="px-4 py-2.5">Provider</th>
                      <th className="px-4 py-2.5">Amount</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-5 py-2.5 text-right">Test webhook</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {data.payments.map((payment) => (
                      <tr
                        key={payment.id}
                        className={
                          activePayment?.id === payment.id ? 'bg-blue-50/40' : 'hover:bg-gray-50'
                        }
                      >
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-gray-900">
                          {payment.reference}
                        </td>
                        <td className="px-4 py-3 text-gray-800">{payment.providerName}</td>
                        <td className="px-4 py-3 whitespace-nowrap text-gray-700">
                          ₹{payment.amount}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-xs font-medium ${getPaymentStatusClasses(
                              payment.status,
                            )}`}
                          >
                            {payment.status}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right">
                          {payment.status === 'PENDING' ? (
                            <div className="inline-flex gap-2">
                              <button
                                type="button"
                                disabled={testingActionKey !== null}
                                onClick={() => void handleTestWebhook(payment, 'SUCCESS')}
                                className="rounded-md border border-green-300 bg-white px-2.5 py-1 text-xs font-medium text-green-700 hover:bg-green-50 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                Success
                              </button>
                              <button
                                type="button"
                                disabled={testingActionKey !== null}
                                onClick={() => void handleTestWebhook(payment, 'FAILED')}
                                className="rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                Fail
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-gray-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        <section
          aria-label="Filter leads"
          className="rounded-xl border border-gray-200 bg-white p-4"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label
                htmlFor="lead-search"
                className="mb-1.5 block text-xs font-medium text-gray-700"
              >
                Search by name or mobile
              </label>
              <input
                id="lead-search"
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="e.g. Rahul or 9876543210"
                className="w-full rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/20"
              />
            </div>

            <div className="sm:w-52">
              <label
                htmlFor="service-filter"
                className="mb-1.5 block text-xs font-medium text-gray-700"
              >
                Service
              </label>
              <select
                id="service-filter"
                value={selectedServiceId}
                onChange={(event) => setSelectedServiceId(event.target.value)}
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/20"
              >
                <option value="all">All services</option>
                {(data?.services ?? []).map((service) => (
                  <option key={service.id} value={String(service.id)}>
                    {service.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="pending-leads-heading"
          className="overflow-hidden rounded-xl border border-amber-200 bg-white"
        >
          <div className="flex items-center justify-between border-b border-amber-100 bg-amber-50/70 px-5 py-3.5">
            <h2
              id="pending-leads-heading"
              className="text-base font-semibold text-gray-900"
            >
              Pending Leads
            </h2>
            <span className="rounded-full border border-amber-200 bg-white px-2.5 py-0.5 text-xs font-medium text-amber-800">
              {pendingLeads.length}
            </span>
          </div>

          {retryNotice && (
            <div
              role={retryNotice.type === 'error' ? 'alert' : 'status'}
              className={`mx-5 mt-4 rounded-lg border px-4 py-3 text-sm font-medium ${
                retryNotice.type === 'success'
                  ? 'border-green-200 bg-green-50 text-green-800'
                  : retryNotice.type === 'warning'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-red-200 bg-red-50 text-red-800'
              }`}
            >
              {retryNotice.text}
            </div>
          )}

          {!data ? (
            <p className="px-5 py-6 text-sm text-gray-500">Loading leads...</p>
          ) : pendingLeads.length === 0 ? (
            <p className="px-5 py-6 text-sm text-gray-500">
              {hasActiveFilter
                ? 'No pending leads match your filter.'
                : 'No pending leads.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead className="border-b border-gray-200 bg-gray-50 text-xs font-medium text-gray-600">
                  <tr>
                    <th className="px-5 py-3">Customer</th>
                    <th className="px-4 py-3">Mobile</th>
                    <th className="px-4 py-3">City</th>
                    <th className="px-4 py-3">Service</th>
                    <th className="px-4 py-3">Reason</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pendingLeads.map((lead) => (
                    <tr key={lead.id} className="align-top hover:bg-amber-50/30">
                      <td className="px-5 py-3.5 font-medium text-gray-900">
                        {lead.name}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-gray-700">
                        {lead.mobile}
                      </td>
                      <td className="px-4 py-3.5 text-gray-700">
                        {lead.city || '—'}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-gray-700">
                        {lead.serviceName}
                      </td>
                      <td className="px-4 py-3.5 text-amber-900">
                        {lead.pendingReason || 'Pending assignment'}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={retryingLeadId !== null}
                          onClick={() => void handleRetryAssignment(lead)}
                          className="rounded-lg bg-blue-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-950 focus:outline-none focus:ring-2 focus:ring-blue-900/30 disabled:cursor-not-allowed disabled:bg-blue-900/60"
                        >
                          {retryingLeadId === lead.id ? 'Retrying...' : 'Retry Assignment'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section
          aria-labelledby="assigned-leads-heading"
          className="overflow-hidden rounded-xl border border-gray-200 bg-white"
        >
          <div className="flex items-center justify-between border-b border-gray-200 px-5 py-3.5">
            <h2
              id="assigned-leads-heading"
              className="text-base font-semibold text-gray-900"
            >
              Assigned Leads
            </h2>
            <span className="rounded-full border border-gray-200 bg-gray-50 px-2.5 py-0.5 text-xs font-medium text-gray-700">
              {assignedLeads.length}
            </span>
          </div>

          {!data ? (
            <p className="px-5 py-6 text-sm text-gray-500">Loading leads...</p>
          ) : assignedLeads.length === 0 ? (
            <p className="px-5 py-6 text-sm text-gray-500">
              {hasActiveFilter
                ? 'No assigned leads match your filter.'
                : 'No assigned leads yet.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="border-b border-gray-200 bg-gray-50 text-xs font-medium text-gray-600">
                  <tr>
                    <th className="px-5 py-3">Customer</th>
                    <th className="px-4 py-3">Mobile</th>
                    <th className="px-4 py-3">City</th>
                    <th className="px-4 py-3">Service</th>
                    <th className="px-5 py-3">Providers</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {assignedLeads.map((lead) => (
                    <tr key={lead.id} className="align-top hover:bg-gray-50">
                      <td className="px-5 py-3.5 font-medium text-gray-900">
                        {lead.name}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-gray-700">
                        {lead.mobile}
                      </td>
                      <td className="px-4 py-3.5 text-gray-700">
                        {lead.city || '—'}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-gray-700">
                        {lead.serviceName}
                      </td>
                      <td className="px-5 py-3.5">
                        {lead.providers.length === 0 ? (
                          <span className="text-gray-400">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {lead.providers.map((provider) => (
                              <span
                                key={provider.id}
                                className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-900"
                              >
                                {provider.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
