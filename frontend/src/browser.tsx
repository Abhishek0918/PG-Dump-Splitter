import {useEffect, useRef, useState} from "react";
import {createRoot} from "react-dom/client";
import {Database, Download, LockKeyhole, UploadCloud} from "lucide-react";
import {sampleFile, SchemaArt} from "./components/Sample";
import {ErdView} from "./components/ErdView";
import {DependencyView} from "./components/DependencyView";
import {HealthAuditPanel} from "./components/HealthAuditPanel";
import type {AuditReport, VisualizationPayload} from "./types";
import "./styles.css";
import "./workspace.css";
import "./browser.css";

type Result = {
  objects:string[];
  summary:Record<string,number>;
  viz:VisualizationPayload;
  audit:AuditReport;
};
const tabs = ["ERD","Dependency Graph","SQL Preview","Schema Health","Restore"];

function BrowserApp() {
  const worker = useRef<Worker | null>(null);
  const [session, setSession] = useState(0);
  const [ready,setReady] = useState(false);
  const [failure,setFailure] = useState("");
  const [file,setFile] = useState<File>();
  const [progress,setProgress] = useState(0);
  const [result,setResult] = useState<Result>();
  const [url,setUrl] = useState("");
  const [tab,setTab] = useState(tabs[0]);
  const [search,setSearch] = useState("");
  const [preview,setPreview] = useState("");
  const [selected,setSelected] = useState(-1);

  useEffect(()=>{
    const w = new Worker("./worker.js",{type:"module"});
    worker.current = w;
    let download = "";
    w.onerror = () => setFailure("Browser engine unavailable. Reload in a modern browser with WebAssembly enabled.");
    w.onmessage = ({data})=>{
      if (typeof data === "number") setProgress(data);
      else if (data.ready) setReady(true);
      else if (data.error) setFailure(data.error);
      else if (data.result) {
        download = URL.createObjectURL(new Blob([data.zip], {type:"application/zip"}));
        setUrl(download);
        setResult(data.result);
      } else setPreview(data.preview);
    };
    w.postMessage("init");
    return ()=>{w.terminate(); if(download) URL.revokeObjectURL(download);};
  },[session]);

  function reset() {
    setSession(s=>s+1); setProgress(0); setResult(undefined); setFile(undefined);
    setReady(false); setFailure(""); setUrl(""); setPreview(""); setSearch(""); setTab(tabs[0]); setSelected(-1);
  }
  function inspect(index:number) {
    setSelected(index);
    setTab(index < 0 ? "Restore":"SQL Preview");
    setPreview("");
    worker.current?.postMessage({index});
  }
  function select(id:string) {
    const index = result?.objects.indexOf(id) ?? -1;
    if(index >= 0) inspect(index);
  }
  const invalid = !file ? "" : !/\.sql$/i.test(file.name) || !file.size || file.size>25*1024*1024
    ? "Choose a nonempty .sql file up to 25 MiB." : "";
  const matches = tab==="SQL Preview" ? result?.objects.filter(id=>id.toLowerCase().includes(search.toLowerCase())) || [] : [];
  return <main className="browser-app">
    <header><a href="../"><Database/>PGSplit</a><span><LockKeyhole size={15}/> In this tab only</span></header>
    {failure ? <section><h1>Unable to split</h1><p role="alert">{failure}</p><button onClick={reset}>Try again</button></section>
    : !result ? <section className="start">
      <div><small>POSTGRESQL / BROWSER WORKSPACE</small>
        <h1>Explore your dump.</h1>
        <p>Split SQL into files, inspect table relationships and download restore scripts. Your dump stays on this device. Closing or refreshing the tab clears this workspace.</p>
        {!progress ? <>
          <label className="drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();setFile(e.dataTransfer.files[0]);}}>
            <UploadCloud size={32}/><strong>{file?.name || "Choose or drop a SQL file"}</strong>
            Plain UTF-8 SQL · up to 25 MiB
            <input type="file" accept=".sql" aria-label="Select SQL file" onChange={e=>setFile(e.target.files?.[0])}/>
          </label>
          {invalid && <p role="alert">{invalid}</p>}
          <div className="actions">
            <button className="run" disabled={!ready || !file || !!invalid} onClick={()=>{setProgress(1);worker.current?.postMessage({file});}}>Process Dump</button>
            <button onClick={()=>setFile(sampleFile())}>Try sample dump</button>
          </div>
          <p role="status">{ready ? "Ready · No server upload" : "Loading the local engine… The first visit downloads WebAssembly."}</p>
        </> : <><progress value={progress} max="100"/><p role="status">{progress>=96?"Preparing ZIP":"Processing locally"} · {progress}%</p><button onClick={reset}>Cancel</button></>}
      </div><SchemaArt/>
    </section> : <>
      <div className="actions">
        <h2>{file?.name}</h2>
        <button onClick={reset}>New split</button>
        <a className="run" href={url} download="pgsplit.zip"><Download size={17}/> Download ZIP</a>
      </div>
      <p>{result.objects.length.toLocaleString()} objects · {result.summary.table_count} tables · {result.summary.column_count} columns · {result.summary.foreign_key_count} foreign keys</p>
      <nav>{tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>{
        if(t==="Restore") inspect(-1);
        else if(t==="SQL Preview") inspect(Math.max(0,selected));
        else setTab(t);
      }}>{t}</button>)}</nav>
      {tab==="ERD" && (result.viz.erd?.tables?.length ? <ErdView visualization={result.viz} onSelect={select}/> : <p>No tables detected. Open SQL Preview to inspect the parsed objects.</p>)}
      {tab==="Dependency Graph" && <DependencyView visualization={result.viz} filter="" onSelect={select}/>}
      {tab==="Schema Health" && <HealthAuditPanel report={result.audit} onSelect={select}/>}
      {tab==="SQL Preview" && <><input type="search" placeholder="Find an object" aria-label="Find an object" value={search} onChange={e=>setSearch(e.target.value)}/>
        <div className="browser-list">{matches.slice(0,80).map(id=><button key={id} onClick={()=>select(id)}>{id}</button>)}</div>
        {matches.length>80 && <p>Showing 80 of {matches.length}. Narrow your search to see more.</p>}
        <h3>{result.objects[selected]}</h3></>}
      {tab==="Restore" && <p>Extract the entire ZIP. Review <code>restore/full_restore.sql</code> and its included files. Run only trusted SQL in an isolated test database. <a href="https://github.com/Abhishek0918/PG-Dump-Splitter#restore-a-dump">Restore guide</a></p>}
      {(tab==="Restore" || tab==="SQL Preview") && <><pre>{preview}</pre><small>Preview limited to 65,536 characters. The ZIP contains complete files.</small></>}
    </>}
    <footer><a href="../">Guide</a> · <a href="./LICENSE.txt">Apache 2.0</a> · <a href="./THIRD-PARTY.txt">Runtime notices</a></footer>
  </main>;
}
createRoot(document.getElementById("root")!).render(<BrowserApp/>);
