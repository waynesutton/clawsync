import { useState } from 'react';
import { useQuery, useMutation } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { SyncBoardLayout } from '../components/syncboard/SyncBoardLayout';
import { useSyncboardToken } from '../hooks/useSyncboardToken';

export function SyncBoardMcp() {
  const { token, hasToken, handleAuthError } = useSyncboardToken();
  const servers = useQuery(api.mcpServers.list, hasToken ? { sessionToken: token } : 'skip');
  const createServer = useMutation(api.mcpServers.create);
  const approveServer = useMutation(api.mcpServers.approve);
  const updateServer = useMutation(api.mcpServers.update);
  const removeServer = useMutation(api.mcpServers.remove);

  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');

  const handleCreate = async () => {
    if (!name || !url) return;

    try {
      await createServer({ sessionToken: token, name, url });
      setName('');
      setUrl('');
      setShowForm(false);
    } catch (err) {
      handleAuthError(err);
    }
  };

  return (
    <SyncBoardLayout title="MCP Servers">
      <div className="mcp-page">
        <div className="page-description">
          <p>
            Connect to external MCP servers to give your agent access to additional tools.
            MCP servers require approval before their tools can be used.
          </p>
          <button className="btn btn-primary" onClick={() => setShowForm(true)}>
            + Add MCP Server
          </button>
        </div>

        {showForm && (
          <div className="add-form card">
            <h3>Add MCP Server</h3>
            <div className="form-group">
              <label>Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="input"
                placeholder="e.g., GitHub MCP"
              />
            </div>
            <div className="form-group">
              <label>URL</label>
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className="input"
                placeholder="https://mcp.example.com"
              />
            </div>
            <div className="form-actions">
              <button className="btn btn-secondary" onClick={() => setShowForm(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleCreate}>
                Add Server
              </button>
            </div>
          </div>
        )}

        <div className="servers-list">
          {servers && servers.length > 0 ? (
            servers.map((server) => (
              <div key={server._id} className="server-card card">
                <div className="server-header">
                  <h3>{server.name}</h3>
                  <div className="server-badges">
                    <span className={`badge ${server.approved ? 'badge-success' : 'badge-warning'}`}>
                      {server.approved ? 'Approved' : 'Pending'}
                    </span>
                    <span className={`badge ${server.enabled ? 'badge-success' : ''}`}>
                      {server.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                    {server.healthStatus && (
                      <span className={`badge ${server.healthStatus === 'healthy' ? 'badge-success' : 'badge-error'}`}>
                        {server.healthStatus}
                      </span>
                    )}
                  </div>
                </div>

                <p className="server-url">{server.url}</p>

                <div className="server-meta">
                  <span>Rate limit: {server.rateLimitPerMinute}/min</span>
                  {server.lastHealthCheck && (
                    <span>
                      Last checked: {new Date(server.lastHealthCheck).toLocaleString()}
                    </span>
                  )}
                </div>

                <div className="server-actions">
                  {!server.approved && (
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => approveServer({ sessionToken: token, id: server._id }).catch(handleAuthError)}
                    >
                      Approve
                    </button>
                  )}
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      updateServer({
                        sessionToken: token,
                        id: server._id,
                        enabled: !server.enabled,
                      }).catch(handleAuthError)
                    }
                  >
                    {server.enabled ? 'Disable' : 'Enable'}
                  </button>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => removeServer({ sessionToken: token, id: server._id }).catch(handleAuthError)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))
          ) : (
            <div className="empty-state">
              <p>No MCP servers configured.</p>
            </div>
          )}
        </div>
      </div>

      <style>{`
        .mcp-page {
          max-width: 800px;
        }

        .page-description {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          margin-bottom: var(--space-6);
        }

        .page-description p {
          color: var(--text-secondary);
          max-width: 500px;
        }

        .add-form {
          margin-bottom: var(--space-6);
        }

        .add-form h3 {
          margin-bottom: var(--space-4);
        }

        .form-group {
          margin-bottom: var(--space-4);
        }

        .form-group label {
          display: block;
          font-weight: 500;
          margin-bottom: var(--space-2);
        }

        .form-actions {
          display: flex;
          justify-content: flex-end;
          gap: var(--space-2);
        }

        .servers-list {
          display: flex;
          flex-direction: column;
          gap: var(--space-4);
        }

        .server-card {
          padding: var(--space-4);
        }

        .server-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: var(--space-2);
        }

        .server-badges {
          display: flex;
          gap: var(--space-2);
        }

        .server-url {
          color: var(--text-secondary);
          font-size: var(--text-sm);
          font-family: var(--font-mono);
          margin-bottom: var(--space-3);
        }

        .server-meta {
          display: flex;
          gap: var(--space-4);
          font-size: var(--text-xs);
          color: var(--text-secondary);
          margin-bottom: var(--space-4);
        }

        .server-actions {
          display: flex;
          gap: var(--space-2);
        }

        .btn-sm {
          padding: var(--space-1) var(--space-3);
          font-size: var(--text-xs);
        }

        .empty-state {
          text-align: center;
          padding: var(--space-8);
          color: var(--text-secondary);
        }
      `}</style>
    </SyncBoardLayout>
  );
}
