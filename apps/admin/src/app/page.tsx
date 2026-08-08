import { redirect } from 'next/navigation';
import { getSession } from '../lib/auth';

export default async function Home(): Promise<React.ReactElement> {
  const session = await getSession();
  if (session) redirect('/dashboard');
  redirect('/login');
}
