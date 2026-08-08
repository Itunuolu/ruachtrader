import { requireAuth } from '@/lib/auth';

export default async function EmergencyPage(): Promise<React.ReactElement> {
  await requireAuth(['admin']);

  return (
    <div style={{ padding: '2rem', maxWidth: '600px', margin: '0 auto' }}>
      <div className="page-header">
        <h1 className="page-title">System-Wide Emergency Stop</h1>
        <p className="page-description">Safety control unavailable</p>
      </div>
      <div className="danger-zone">
        <h2 className="danger-zone-title">Activation is blocked</h2>
        <p>
          The system-wide emergency endpoint and its immutable audit transaction are not yet
          implemented. This dashboard will not simulate or claim that deployments were stopped. Use
          the approved deployment-specific stop and quarantine controls until the M8 safety action
          is implemented and verified.
        </p>
      </div>
    </div>
  );
}
