'use client';

import Link from 'next/link';
import { type FormEvent, useState } from 'react';

const SERVICES = [
  { id: 1, label: 'Service 1' },
  { id: 2, label: 'Service 2' },
  { id: 3, label: 'Service 3' },
] as const;

const MOBILE_REGEX = /^\d{10}$/;

type BannerMessage = {
  type: 'success' | 'error';
  text: string;
} | null;

export default function RequestServiceForm() {
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [city, setCity] = useState('');
  const [serviceId, setServiceId] = useState<number | null>(null);
  const [description, setDescription] = useState('');

  const [mobileTouched, setMobileTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [banner, setBanner] = useState<BannerMessage>(null);

  const trimmedMobile = mobile.trim();
  const isMobileValid = MOBILE_REGEX.test(trimmedMobile);
  const showMobileError = (mobileTouched || submitted) && !isMobileValid;
  const showNameError = submitted && !name.trim();
  const showServiceError = submitted && serviceId === null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    setSubmitted(true);
    setBanner(null);

    if (!name.trim() || !isMobileValid || serviceId === null) {
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          mobile: trimmedMobile,
          city: city.trim(),
          serviceId,
          description: description.trim(),
        }),
      });

      if (response.status === 409) {
        setBanner({
          type: 'error',
          text: 'A request for this service from this number already exists.',
        });
        return;
      }

      if (!response.ok) {
        let errorText = 'Something went wrong. Please try again.';
        try {
          const payload = (await response.json()) as { error?: unknown };
          if (typeof payload.error === 'string' && payload.error.trim()) {
            errorText = payload.error;
          }
        } catch {
          // Keep fallback error message if response body is not JSON.
        }
        setBanner({ type: 'error', text: errorText });
        return;
      }

      // Show the same confirmation message for both assigned and pending leads.
      setBanner({
        type: 'success',
        text: 'Your request has been received. A provider will contact you soon.',
      });
      setName('');
      setMobile('');
      setCity('');
      setServiceId(null);
      setDescription('');
      setMobileTouched(false);
      setSubmitted(false);
    } catch {
      setBanner({
        type: 'error',
        text: 'Unable to submit your request right now. Please try again.',
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen w-full bg-gray-100 px-4 py-10 text-gray-900 sm:py-16">
      <div className="mx-auto w-full max-w-lg rounded-xl border border-gray-200 bg-white p-6 sm:p-8">
        <header className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
              Request a Service
            </h1>
            <p className="mt-1.5 text-sm text-gray-600">
              Fill in your details below and we&apos;ll connect you with the right provider.
            </p>
          </div>
          <Link
            href="/dashboard"
            className="shrink-0 rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 transition-colors hover:border-gray-400 hover:bg-gray-50 hover:text-gray-900"
          >
            Dashboard
          </Link>
        </header>

        {banner && (
          <div
            role={banner.type === 'error' ? 'alert' : 'status'}
            className={`mb-5 rounded-lg border px-4 py-3 text-sm font-medium ${
              banner.type === 'success'
                ? 'border-green-200 bg-green-50 text-green-800'
                : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            {banner.text}
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <div>
            <label htmlFor="full-name" className="mb-1.5 block text-sm font-medium text-gray-800">
              Full name
            </label>
            <input
              id="full-name"
              name="name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Rahul Sharma"
              aria-invalid={showNameError}
              className="w-full rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/20"
            />
            {showNameError && (
              <p className="mt-1 text-xs text-red-600">Please enter your full name.</p>
            )}
          </div>

          <div>
            <label htmlFor="mobile" className="mb-1.5 block text-sm font-medium text-gray-800">
              Mobile number
            </label>
            <input
              id="mobile"
              name="mobile"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              value={mobile}
              onChange={(event) => setMobile(event.target.value)}
              onBlur={() => setMobileTouched(true)}
              placeholder="9876543210"
              aria-invalid={showMobileError}
              className={`w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 ${
                showMobileError
                  ? 'border-red-500 focus:border-red-600 focus:ring-red-500/20'
                  : 'border-gray-300 focus:border-blue-900 focus:ring-blue-900/20'
              }`}
            />
            {showMobileError && (
              <p className="mt-1 text-xs text-red-600">
                Please enter an exact 10-digit mobile number.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="city" className="mb-1.5 block text-sm font-medium text-gray-800">
              City
            </label>
            <input
              id="city"
              name="city"
              type="text"
              autoComplete="address-level2"
              value={city}
              onChange={(event) => setCity(event.target.value)}
              placeholder="e.g. Mumbai"
              className="w-full rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/20"
            />
          </div>

          <fieldset>
            <legend className="mb-1.5 block text-sm font-medium text-gray-800">Service</legend>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {SERVICES.map((service) => {
                const isSelected = serviceId === service.id;
                return (
                  <button
                    key={service.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setServiceId(service.id)}
                    className={`rounded-lg border px-4 py-3 text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-blue-900/25 ${
                      isSelected
                        ? 'border-blue-900 bg-blue-50 text-blue-900'
                        : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400 hover:bg-gray-50'
                    }`}
                  >
                    {service.label}
                  </button>
                );
              })}
            </div>
            {showServiceError && (
              <p className="mt-1 text-xs text-red-600">Please select a service.</p>
            )}
          </fieldset>

          <div>
            <label htmlFor="description" className="mb-1.5 block text-sm font-medium text-gray-800">
              Description
            </label>
            <textarea
              id="description"
              name="description"
              rows={4}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Describe what you need help with..."
              className="w-full resize-y rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/20"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-lg bg-blue-900 px-4 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-blue-950 focus:outline-none focus:ring-2 focus:ring-blue-900/30 disabled:cursor-not-allowed disabled:bg-blue-900/60"
          >
            {isSubmitting ? 'Submitting...' : 'Submit'}
          </button>
        </form>
      </div>
    </main>
  );
}
