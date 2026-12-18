import { buildPath } from '../app/router.jsx';
import { EmptyState, PageHeader } from '../components/common/CommonUi.jsx';

export function NotFoundPage({ pathname, onNavigate }) {
  return (
    <div className="page-container">
      <PageHeader
        title="Page Not Found"
        subtitle={`No route matches "${pathname}".`}
      />
      <EmptyState
        title="Route not found"
        description="The requested repository, snapshot, or page URL could not be resolved."
        action={
          <div className="row">
            <button type="button" onClick={() => onNavigate(buildPath('workspace'))}>
              Back to Workspace
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => onNavigate(buildPath('repositories'))}
            >
              Browse Repositories
            </button>
          </div>
        }
      />
    </div>
  );
}
