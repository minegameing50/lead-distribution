import type { Metadata } from 'next';
import RequestServiceForm from './request-service-form';

export const metadata: Metadata = {
  title: 'Request a Service',
  description: 'Fill in your details and we will connect you with the right provider.',
};

export default function Home() {
  return <RequestServiceForm />;
}
