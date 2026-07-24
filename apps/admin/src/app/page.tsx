import { loadAdminEnvironment } from '../environment';

export default function Home(): React.ReactElement {
  const environment = loadAdminEnvironment();

  return (
    <main>
      <section aria-labelledby="foundation-title">
        <p className="eyebrow">Milestone 1</p>
        <h1 id="foundation-title">{environment.NEXT_PUBLIC_APP_NAME}</h1>
        <p>
          The administration dashboard foundation is healthy. Authentication, broker, artifact,
          terminal, and trading features are intentionally not implemented.
        </p>
      </section>
    </main>
  );
}
