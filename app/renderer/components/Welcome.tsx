import { openDialog, openExample, openProjectDialog, openProjectPath } from '../state/actions';
import { useStore } from '../state/store';

export function Welcome() {
  const recent = useStore((s) => s.recent);
  const examples = useStore((s) => s.examples);
  const project = useStore((s) => s.project);
  return (
    <div className="welcome" data-testid="welcome">
      <div className="welcome-inner">
        <h1>NanoLogic</h1>
        <p className="lede">Write Verilog, simulate it, try it on a virtual FPGA board, then export to Quartus or Vivado.</p>

        {project && (
          <div className="notice" style={{ marginTop: 24, marginBottom: 0 }}>
            <strong>{project.project.name}</strong> is open. Double-click a file in the sidebar to edit it.
          </div>
        )}

        <h2>Get started</h2>
        <div className="card-grid">
          <button className="card" onClick={() => openDialog('newProject')} data-testid="welcome-new">
            <div className="title">New Project</div>
            <div className="desc">A DE10-Lite or Basys 3 project with a starter top-level file.</div>
          </button>
          <button className="card" onClick={() => void openProjectDialog()}>
            <div className="title">Open Project</div>
            <div className="desc">Open an existing .nlproj file.</div>
          </button>
          <button className="card" onClick={() => openDialog('import')} data-testid="welcome-import">
            <div className="title">Import Folder</div>
            <div className="desc">Bring in a folder of Verilog files, such as Quartus or ModelSim coursework.</div>
          </button>
        </div>

        <h2>Examples</h2>
        <div className="card-grid">
          {examples.map((e) => (
            <button className="card" key={e.id} onClick={() => void openExample(e.id)} data-testid={`example-${e.id}`}>
              <div className="title">{e.title}</div>
              <div className="desc">{e.description}</div>
            </button>
          ))}
        </div>

        {recent.length > 0 && (
          <>
            <h2>Recent</h2>
            <div className="link-list">
              {recent.map((p) => (
                <button key={p} onClick={() => void openProjectPath(p)} title={p}>
                  <span>{p.split(/[\\/]/).pop()}</span> <span className="secondary mono" style={{ fontSize: 'var(--font-size-xs)' }}>{p}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
