import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, FileCode2, GitCompare, UploadCloud, Network, ShieldCheck, History, Search } from "lucide-react";
import { useWorkspace } from "../contexts/AppContext";
import { SampleButton, SchemaArt } from "../components/Sample";
import { formatBytes, formatDate, prettyJobName } from "../utils";

export default function DashboardPage() {
  const { jobs, openJob, refreshJobs } = useWorkspace();
  const navigate = useNavigate();
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(6);
  const running = jobs.filter(j => ["queued","running"].includes(j.status));
  const done = jobs.filter(j => j.status === "completed");
  useEffect(() => {
    if (!running.length) return;
    const timer = setInterval(() => void refreshJobs(), 2500);
    return () => clearInterval(timer);
  }, [running.length, refreshJobs]);
  const visible = jobs.filter(j => (!filter || j.status === filter) && prettyJobName(j).toLowerCase().includes(query.trim().toLowerCase()));
  function open(id: string, view = "overview") {
    void openJob(id);
    navigate("/splitter?view=" + view);
  }
  return <div className="home">
    <section className="welcome">
      <div><span className="kicker">PostgreSQL workspace</span>
      <h1>Explore your database dump</h1>
      <p>Split a SQL file into objects, trace table relationships and review the restore order.</p>
      <div className="action-line"><button className="main-action" onClick={() => navigate("/splitter?new=1")}><UploadCloud size={18}/> New split</button><SampleButton/></div></div>
      <SchemaArt/>
    </section>
    <section className="totals" aria-label="Recent job totals">
      {[["Recent jobs", jobs.length],["Completed",done.length],["In progress",running.length],["Input size",jobs.length ? formatBytes(jobs.reduce((a,j)=>a+j.file_size_bytes,0)) : "0 B"]].map(([label,n])=><div key={label}><span>{label}</span><strong>{n}</strong></div>)}
    </section>
    <div className="home-columns">
      <section className="sheet">
        <div className="sheet-title"><h2><History/> Job history</h2>
        <select aria-label="Filter by status" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All statuses</option>{["completed","running","queued","failed","cancelled"].map(s=><option key={s}>{s}</option>)}</select></div>
        {jobs.length > 0 && <label className="find"><Search size={17}/><input type="search" aria-label="Search jobs" placeholder="Search by filename" value={query} onChange={e=>setQuery(e.target.value)}/></label>}
        {visible.slice(0,limit).map(j=><button key={j.job_id} className="history-item" onClick={()=>open(j.job_id)}>
          <FileCode2/><span><strong>{prettyJobName(j)}</strong><small>{formatBytes(j.file_size_bytes)} · {formatDate(j.created_at)} · {j.object_count} objects</small></span>
          <span className={"status-pill "+j.status}>{j.status}</span><ArrowRight size={16}/>
        </button>)}
        {!visible.length && <div className="blank">{jobs.length ? <><p>No jobs match your filters.</p><button className="tool-button" onClick={()=>{setQuery("");setFilter("")}}>Clear filters</button></> : <><FileCode2 size={32}/><h3>Your first split starts here</h3><p>Try the bookshop sample or upload a plain SQL dump.</p><SampleButton/></>}</div>}
        {visible.length>limit && <button className="tool-button" onClick={()=>setLimit(limit+10)}>Show more jobs</button>}
      </section>
      <aside className="sheet guide"><h2>{done.length ? "Continue exploring" : "Sample walkthrough"}</h2>
      {done.length ? <><p>{prettyJobName(done[0])}</p>
        <button onClick={()=>open(done[0].job_id,"erd")}><Network/> Table relationships <ArrowRight/></button>
        <button onClick={()=>open(done[0].job_id,"health")}><ShieldCheck/> Schema health <ArrowRight/></button>
        <button onClick={()=>open(done[0].job_id,"restore")}><FileCode2/> Restore plan <ArrowRight/></button>
        {done.length>1 && <button onClick={()=>navigate("/compare")}><GitCompare/> Compare schemas <ArrowRight/></button>}</>
        : <ol><li>Process the synthetic bookshop dump.</li><li>Follow orders back to customers in the ERD.</li><li>Find the missing primary key on notes and inspect its SQL.</li></ol>}
      </aside>
    </div>
  </div>;
}
