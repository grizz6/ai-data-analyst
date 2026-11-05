import { useEffect, useRef, useState } from "react";
import { getSession, uploadDataset } from "./api";
import AnalysisDashboard from "./components/AnalysisDashboard";
import RecentAnalyses from "./components/RecentAnalyses";
import UploadPanel from "./components/UploadPanel";
import { forgetAll, forgetAnalysis, loadRecent, rememberAnalysis, type RecentAnalysis } from "./recent";
import { setTheme, useTheme } from "./theme";
import type { AnalysisResult } from "./types";

// Past this, the server is stuck or gone; better to say so than spin forever.
const UPLOAD_TIMEOUT_MS = 10 * 60_000;

function ThemeToggle() {
  const theme = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      onClick={() => setTheme(next)}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        {theme === "dark" ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </>
        ) : (
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
        )}
      </svg>
    </button>
  );
}

function Elapsed() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, []);
  return <span className="elapsed">{seconds} s</span>;
}

export default function App() {
  const [result, setResult] = useState<AnalysisResult | null>(null);
  // Kept so another sheet of the same workbook can be analyzed without re-picking the file.
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentAnalysis[]>(loadRecent);
  const [notice, setNotice] = useState<string | null>(null);
  const upload = useRef<AbortController | null>(null);

  const show = (data: AnalysisResult) => {
    setResult(data);
    setRecent(
      rememberAnalysis({
        sessionId: data.session_id,
        filename: data.sheet_name ? `${data.filename} (${data.sheet_name})` : data.filename,
        rows: data.row_count,
        columns: data.column_count,
        openedAt: Date.now(),
      }),
    );
    window.scrollTo({ top: 0 });
  };

  const analyze = async (target: File, sheet?: string) => {
    upload.current?.abort();
    const controller = new AbortController();
    upload.current = controller;
    const timer = setTimeout(() => controller.abort("timeout"), UPLOAD_TIMEOUT_MS);
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const data = await uploadDataset(target, sheet, controller.signal);
      setFile(target);
      show(data);
    } catch (e) {
      if (controller.signal.aborted) {
        if (controller.signal.reason === "timeout") {
          setError("The analysis took too long and was stopped. Try again, or try a smaller file.");
        }
      } else if (e instanceof TypeError) {
        // fetch throws TypeError when the connection drops before an answer.
        setError("Lost the connection to the server. Check your internet and try again.");
      } else {
        setError(e instanceof Error ? e.message : "Upload failed");
      }
    } finally {
      clearTimeout(timer);
      if (upload.current === controller) {
        upload.current = null;
        setLoading(false);
      }
    }
  };

  const cancel = () => {
    upload.current?.abort();
    upload.current = null;
    setLoading(false);
  };

  const reopen = async (sessionId: string) => {
    setLoading(true);
    setError(null);
    try {
      setFile(null);
      show(await getSession(sessionId));
    } catch (e) {
      // Expired or gone: drop it from the list so it isn't offered again.
      setRecent(forgetAnalysis(sessionId));
      setError(e instanceof Error ? e.message : "Couldn't open that analysis");
    } finally {
      setLoading(false);
    }
  };

  const startOver = () => {
    setResult(null);
    setFile(null);
    setError(null);
    setNotice(null);
  };

  const deleted = () => {
    if (result) setRecent(forgetAnalysis(result.session_id));
    startOver();
    setNotice("The analysis was deleted from the server.");
  };

  return (
    <>
      <div className="topbar">
        <div className="topbar-inner">
          <span className="brand">Data Analyst</span>
          <div className="topbar-actions">
            {result && (
              <button type="button" className="btn secondary" onClick={startOver}>
                New analysis
              </button>
            )}
            <ThemeToggle />
          </div>
        </div>
      </div>

      <main className="app">
        {!result && (
          <>
            <header className="hero">
              <h1>Explore a spreadsheet</h1>
              <p>
                Upload a CSV or Excel file to see its quality problems, a profile of each column, how the
                columns relate, and what the data can and can't tell you.
              </p>
            </header>
            <div className="panel">
              <UploadPanel onUpload={(f) => analyze(f)} onReject={setError} loading={loading} />
              {notice && (
                <p className="notice" role="status">
                  {notice}
                </p>
              )}
              {error && (
                <p className="error-msg" role="alert">
                  {error}
                </p>
              )}
              {loading && (
                <div className="loading" role="status">
                  <span className="spinner" aria-hidden="true" />
                  <div>
                    <p className="loading-title">
                      Analyzing your file <Elapsed />
                    </p>
                    <p className="muted">
                      Large files can take a few minutes, and so can the first upload after the server has been
                      idle.
                    </p>
                  </div>
                  <button type="button" className="btn secondary small-btn" onClick={cancel}>
                    Cancel
                  </button>
                </div>
              )}
            </div>
            <RecentAnalyses
              items={recent}
              disabled={loading}
              onOpen={reopen}
              onClear={() => setRecent(forgetAll())}
            />
            <details className="privacy-note">
              <summary>What happens to your file</summary>
              <p>
                It is analyzed on this server and the results are deleted an hour after you last open them,
                or straight away if you press Delete. Only you have the link. If a language model is set up,
                it receives the computed results (column names, statistics and common values), never the raw
                file.
              </p>
            </details>
          </>
        )}

        {result && (
          <>
            {error && (
              <p className="error-msg" role="alert">
                {error}
              </p>
            )}
            <AnalysisDashboard
              key={result.session_id}
              result={result}
              loading={loading}
              onAnalyzeSheet={file ? (sheet) => analyze(file, sheet) : undefined}
              onDeleted={deleted}
            />
          </>
        )}
      </main>
    </>
  );
}
