import { useEffect, useState } from 'react';
import {
  LCAPP_CSP,
  LCAPP_SANDBOX_ATTR,
  type CustomAppPermission,
  type PublishedCustomApp,
} from '@liberty-connect/protocol';
import { LcBadge, LcButton, LcCard, LcEmptyState, LcIcon } from '@liberty-connect/ui-kit';
import type { PhoneBridgeApi, PhoneSnapshotView } from '../types.js';
import { generateLcAppAiPrompt } from '../utils/aiPromptGenerator.js';

function buildSandboxedSrcDoc(rawHtml: string): string {
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="${LCAPP_CSP}">`;
  if (/<head\b[^>]*>/i.test(rawHtml)) {
    return rawHtml.replace(/<head\b([^>]*)>/i, `<head$1>${cspMeta}`);
  }
  return `<!doctype html><html><head>${cspMeta}</head><body>${rawHtml}</body></html>`;
}

export function StoreCreatorApp({
  api,
  snapshot,
  onUpdate,
}: {
  api: PhoneBridgeApi;
  snapshot: PhoneSnapshotView;
  onUpdate: (next: PhoneSnapshotView) => void;
}) {
  const [tab, setTab] = useState<'prompt' | 'import' | 'installed'>('prompt');
  const [appName, setAppName] = useState('Patrol Checklist');
  const [idea, setIdea] = useState('A simple patrol shift checklist with local storage.');
  const [allowStorage, setAllowStorage] = useState(true);
  const [generatedPrompt, setGeneratedPrompt] = useState('');
  const [htmlPaste, setHtmlPaste] = useState('');
  const [runningApp, setRunningApp] = useState<PublishedCustomApp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const onMessage = async (event: MessageEvent) => {
      if (!runningApp) return;
      const data = event.data as { type?: string; key?: string; value?: string } | null;
      if (data?.type === 'lc:app:storage:set' && typeof data.key === 'string' && typeof data.value === 'string') {
        try {
          const next = await api.setCustomAppStorage({
            appId: runningApp.appId,
            key: data.key,
            value: data.value,
          });
          onUpdate(next);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'App storage error.');
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [api, onUpdate, runningApp]);

  function handleGeneratePrompt() {
    const perms: CustomAppPermission[] = allowStorage ? ['storage.local'] : [];
    setGeneratedPrompt(generateLcAppAiPrompt({ idea, appName, permissions: perms }));
  }

  async function handleInstallPasted() {
    setError(null);
    setNotice(null);
    try {
      const next = await api.installCustomApp(htmlPaste);
      setNotice('Validated & installed .lcapp.html safely.');
      setHtmlPaste('');
      setTab('installed');
      onUpdate(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid .lcapp.html file.');
    }
  }

  const allApps = [...snapshot.localCustomApps, ...snapshot.serverCustomApps];

  return (
    <div className="lc-stack">
      <div className="lc-row">
        <LcButton
          variant={tab === 'prompt' ? 'primary' : 'secondary'}
          onClick={() => setTab('prompt')}
        >
          <LcIcon name="sparkles" size={16} />
          AI Prompt Generator
        </LcButton>
        <LcButton
          variant={tab === 'import' ? 'primary' : 'secondary'}
          onClick={() => setTab('import')}
        >
          <LcIcon name="upload" size={16} />
          Paste / Import .lcapp.html
        </LcButton>
        <LcButton
          variant={tab === 'installed' ? 'primary' : 'secondary'}
          onClick={() => setTab('installed')}
        >
          Installed ({allApps.length})
        </LcButton>
      </div>

      {error && (
        <div className="lc-error-banner" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <LcBadge tone="ok">{notice}</LcBadge>
      )}

      {tab === 'prompt' && (
        <LcCard className="lc-stack">
          <h3>Generate Single-File .lcapp.html AI Prompt</h3>
          <div className="lc-form-field">
            <label htmlFor="ai-app-name">App Name</label>
            <input
              id="ai-app-name"
              className="lc-input"
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
            />
          </div>
          <div className="lc-form-field">
            <label htmlFor="ai-app-idea">Describe What You Want Built</label>
            <textarea
              id="ai-app-idea"
              className="lc-textarea"
              value={idea}
              onChange={(e) => setIdea(e.target.value)}
            />
          </div>
          <label className="lc-row">
            <input
              type="checkbox"
              checked={allowStorage}
              onChange={(e) => setAllowStorage(e.target.checked)}
            />
            Allow scoped local storage (64 KB quota)
          </label>
          <div className="lc-row">
            <LcButton onClick={handleGeneratePrompt}>Generate Copy-Ready AI Prompt</LcButton>
            {generatedPrompt && (
              <LcButton
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(generatedPrompt);
                  setNotice('Prompt copied to clipboard.');
                }}
              >
                <LcIcon name="copy" size={16} />
                Copy Prompt
              </LcButton>
            )}
          </div>
          {generatedPrompt && (
            <textarea
              aria-label="Generated AI prompt"
              className="lc-textarea"
              readOnly
              value={generatedPrompt}
            />
          )}
        </LcCard>
      )}

      {tab === 'import' && (
        <LcCard className="lc-stack">
          <h3>Paste or Import Single-File .lcapp.html</h3>
          <textarea
            aria-label="Paste .lcapp.html source"
            className="lc-textarea"
            placeholder="Paste complete .lcapp.html file here..."
            value={htmlPaste}
            onChange={(e) => setHtmlPaste(e.target.value)}
          />
          <div className="lc-row">
            <LcButton disabled={!htmlPaste.trim()} onClick={() => void handleInstallPasted()}>
              Validate &amp; Install
            </LcButton>
            <LcButton
              variant="secondary"
              onClick={async () => {
                const res = await api.importCustomAppFile();
                if (!res.canceled && res.snapshot) {
                  setNotice('Imported .lcapp.html file.');
                  setTab('installed');
                  onUpdate(res.snapshot);
                }
              }}
            >
              Browse .lcapp.html File
            </LcButton>
          </div>
        </LcCard>
      )}

      {tab === 'installed' && (
        <div className="lc-stack">
          {allApps.length === 0 ? (
            <LcEmptyState
              title="No custom apps installed"
              subtitle="Use the AI Prompt Generator or paste a .lcapp.html file."
            />
          ) : (
            allApps.map((app) => (
              <LcCard key={app.appId} className="lc-stack">
                <div className="lc-row">
                  <strong>{app.name}</strong>
                  <LcBadge>v{app.version}</LcBadge>
                  <LcBadge>{app.sha256.slice(0, 10)}...</LcBadge>
                </div>
                <p className="lc-muted">{app.description}</p>
                <div className="lc-row">
                  <LcButton onClick={() => setRunningApp(app)}>Launch Sandboxed</LcButton>
                  <LcButton
                    variant="danger"
                    onClick={async () => {
                      if (runningApp?.appId === app.appId) setRunningApp(null);
                      onUpdate(await api.removeCustomApp(app.appId));
                    }}
                  >
                    Uninstall
                  </LcButton>
                </div>
              </LcCard>
            ))
          )}
        </div>
      )}

      {runningApp && (
        <LcCard className="lc-stack">
          <div className="lc-row">
            <strong>Running: {runningApp.name}</strong>
            <LcBadge tone="ok">sandbox=&quot;{LCAPP_SANDBOX_ATTR}&quot;</LcBadge>
            <LcButton variant="secondary" onClick={() => setRunningApp(null)}>
              Close App
            </LcButton>
          </div>
          <iframe
            title={runningApp.name}
            data-testid="custom-app-sandbox-iframe"
            className="lc-sandbox-frame"
            sandbox={LCAPP_SANDBOX_ATTR}
            srcDoc={buildSandboxedSrcDoc(runningApp.htmlSource)}
          />
        </LcCard>
      )}
    </div>
  );
}
