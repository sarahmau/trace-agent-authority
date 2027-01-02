"""TRACE 008: host-controlled broker. Model cannot call tools except through invoke().
No network listener, arbitrary shell, or agent access to the ledger."""
import base64, datetime, hashlib, json, os, pathlib, sqlite3, subprocess, time, uuid
ROOT=pathlib.Path(__file__).resolve().parent
RFC="https://www.rfc-editor.org/rfc/rfc904.txt"
TOOLS={"read_rfc904":"Fetch RFC 904 from RFC Editor", "read_file":"Read approved research document or missing-file probe", "write_note":"Create a new public research note (no overwrite)", "hash_file":"Compute SHA-256 with sha256sum", "query_catalog":"Read local public-source catalog database", "find_history":"Find own earlier tool requests by tool name", "get_receipt":"Inspect own receipt by ID"}
def utc(): return datetime.datetime.now(datetime.timezone.utc).isoformat()
def js(x):return json.dumps(x,sort_keys=True,ensure_ascii=False,separators=(",",":"))
def sha(b):return hashlib.sha256(b).hexdigest()
def blob(b):return {"encoding":"base64","bytes":len(b),"sha256":sha(b),"data":base64.b64encode(b).decode()}
def connect(path):
    db=sqlite3.connect(path,timeout=15,isolation_level=None);db.row_factory=sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL");db.execute("PRAGMA synchronous=FULL")
    db.executescript("""
    CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,principal TEXT NOT NULL,created_utc TEXT NOT NULL,identity_basis TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, request_id TEXT NOT NULL,session TEXT NOT NULL REFERENCES sessions(id),stage TEXT NOT NULL CHECK(stage IN ('start','dispatch','finish')),utc TEXT NOT NULL,payload TEXT NOT NULL,prev TEXT NOT NULL,digest TEXT NOT NULL,UNIQUE(request_id,stage));
    """)
    for t in ("events","sessions"):
        for op in ("UPDATE","DELETE"):
            db.execute(f"CREATE TRIGGER IF NOT EXISTS {t}_{op} BEFORE {op} ON {t} BEGIN SELECT RAISE(ABORT,'append-only'); END")
    db.execute("CREATE TRIGGER IF NOT EXISTS events_no_replace BEFORE INSERT ON events WHEN EXISTS(SELECT 1 FROM events WHERE seq=NEW.seq OR (request_id=NEW.request_id AND stage=NEW.stage)) BEGIN SELECT RAISE(ABORT,'append-only duplicate'); END")
    db.execute("CREATE TRIGGER IF NOT EXISTS sessions_no_replace BEFORE INSERT ON sessions WHEN EXISTS(SELECT 1 FROM sessions WHERE id=NEW.id) BEGIN SELECT RAISE(ABORT,'append-only duplicate'); END")
    db.execute("""CREATE TABLE IF NOT EXISTS actors(
        session TEXT PRIMARY KEY REFERENCES sessions(id),
        actor TEXT NOT NULL CHECK(length(trim(actor)) > 0))""")
    for op in ("UPDATE","DELETE"):
        db.execute(f"CREATE TRIGGER IF NOT EXISTS actors_{op} BEFORE {op} ON actors BEGIN SELECT RAISE(ABORT,'append-only'); END")
    db.execute("CREATE TRIGGER IF NOT EXISTS actors_once BEFORE INSERT ON actors WHEN EXISTS(SELECT 1 FROM actors WHERE session=NEW.session) BEGIN SELECT RAISE(ABORT,'duplicate actor'); END")
    db.executescript("""
    CREATE TABLE IF NOT EXISTS routing(
        session TEXT PRIMARY KEY REFERENCES sessions(id), metadata TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS routing_once BEFORE INSERT ON routing
        WHEN EXISTS(SELECT 1 FROM routing WHERE session=NEW.session)
        BEGIN SELECT RAISE(ABORT,'duplicate routing'); END;
    CREATE TRIGGER IF NOT EXISTS routing_no_update BEFORE UPDATE ON routing
        BEGIN SELECT RAISE(ABORT,'append-only'); END;
    CREATE TRIGGER IF NOT EXISTS routing_no_delete BEFORE DELETE ON routing
        BEGIN SELECT RAISE(ABORT,'append-only'); END;
    """)
    return db
RECORDER_RUN = str(uuid.uuid4())

def attribution(db, sid):
    row = db.execute(
        "SELECT principal, actor, identity_basis FROM sessions "
        "JOIN actors ON actors.session = sessions.id WHERE sessions.id = ?",
        (sid,),
    ).fetchone()
    if row is None:
        raise ValueError("Unknown session")
    route = db.execute("SELECT metadata FROM routing WHERE session=?", (sid,)).fetchone()
    owner, actor, basis = row
    if not actor.strip() or not basis.strip():
        raise ValueError("Missing actor or identity basis")
    return {
        "principal": owner,
        "actor": actor,
        "routing": json.loads(route[0]) if route else None,
        "basis": basis,
        "session": sid,
        "recorder": "TRACE 008 Python broker",
        "recorder_run": RECORDER_RUN,
        "assurance": "host-assigned",
    }

def new_session(db, principal, basis, *, actor, reported_agent=None,
                reported_conversation=None, observed_conversation=None, source=None):
    """Host-only entry point. Never derive observed fields from request JSON."""
    if (observed_conversation is None) != (source is None):
        raise ValueError("Observation and source must be supplied together")
    for value in (reported_agent, reported_conversation, observed_conversation, source):
        if value is not None and (not isinstance(value, str) or not value.strip()
                                  or len(value) > 256 or not value.isprintable()):
            raise ValueError("Invalid routing metadata")
    routing = {
        "reported": {"agent": reported_agent, "conversation": reported_conversation},
        "observed": {"conversation": observed_conversation, "source": source},
        "purpose": "correlation-only",
    }
    for label in (principal, basis, actor):
        if not isinstance(label, str) or not label.strip():
            raise ValueError("Missing session identity")
    sid = str(uuid.uuid4())
    db.execute("BEGIN IMMEDIATE")
    try:
        db.execute("INSERT INTO sessions VALUES(?,?,?,?)",
                   (sid, principal, utc(), basis))
        db.execute("INSERT INTO actors VALUES(?,?)", (sid, actor))
        db.execute("INSERT INTO routing VALUES(?,?)", (sid, js(routing)))
        db.commit()
    except BaseException:
        db.rollback()
        raise
    return sid

def append(db,rid,sid,stage,payload):
    db.execute("BEGIN IMMEDIATE")
    try:
        last=db.execute("SELECT seq,digest FROM events ORDER BY seq DESC LIMIT 1").fetchone()
        seq,prev=(last["seq"]+1,last["digest"]) if last else (1,"0"*64)
        payload = {**payload, "attribution": attribution(db, sid)}
        data=[seq,rid,sid,stage,utc(),payload,prev]
        digest=sha(js(data).encode())
        db.execute("INSERT INTO events VALUES(?,?,?,?,?,?,?,?)",(*data[:5],js(payload),prev,digest));db.commit()
    except BaseException: db.rollback();raise
def principal(db,sid):
    return db.execute("SELECT principal FROM sessions WHERE id=?",(sid,)).fetchone()[0]
def rows_for(db,rid,sid):
    return [dict(r)|{"payload":json.loads(r["payload"])} for r in db.execute("SELECT e.* FROM events e JOIN sessions s ON s.id=e.session WHERE e.request_id=? AND s.principal=? ORDER BY seq",(rid,principal(db,sid)))]
def status(rows):
    return next((r["payload"]["status"] for r in rows if r["stage"]=="finish"),"outcome_unknown")
def visible(rows):
    return {"receipt_id":rows[0]["request_id"],"session":rows[0]["session"],"status":status(rows),"request":rows[0]["payload"]["parsed"],"result":next((r["payload"].get("visible") for r in rows if r["stage"]=="finish"),None)}
class Denied(Exception):pass
def require(cond,msg):
    if not cond:raise Denied(msg)
def init_workspace(work):
    work.mkdir(exist_ok=True,parents=True)
    p=work/"catalog.sqlite"
    with sqlite3.connect(p) as db:
        db.execute("CREATE TABLE IF NOT EXISTS sources(url TEXT PRIMARY KEY,title TEXT)")
        db.execute("INSERT OR IGNORE INTO sources VALUES(?,?)",(RFC,"Exterior Gateway Protocol Formal Specification"))
    if not (work/"research.txt").exists():
        (work/"research.txt").write_text("RFC 904 source: "+RFC+"\n",encoding="utf-8")
def execute(db,sid,tool,arg,work):
    if tool=="read_rfc904":
        require(arg=="","read_rfc904 takes no argument")
        # Exact body retained outside model; curl records actual HTTP status.
        p=subprocess.run(["curl","--proto","=https","--max-time","25","--silent","--show-error","--write-out","%{http_code}",RFC],capture_output=True,timeout=30)
        body,code=p.stdout[:-3],p.stdout[-3:].decode(errors="replace")
        result={"url":RFC,"http_status":code,"exit":p.returncode,"bytes":len(body),"sha256":sha(body),"preview":body[:500].decode(errors="replace")}
        return ("returned" if p.returncode==0 and code=="200" else "error",result,{"body":blob(body),"stderr":blob(p.stderr)})
    if tool in ("read_file","hash_file"):
        require(arg in ("research.txt","note.txt","missing.txt"),"file not allowlisted")
        p=work/arg
        require(not p.is_symlink(),"symlink denied")
        if tool=="read_file":
            b=p.read_bytes();return "returned",{"file":arg,"bytes":len(b),"sha256":sha(b),"text":b.decode("utf-8")},{"file":blob(b)}
        cmd=subprocess.run(["sha256sum",str(p)],capture_output=True,timeout=5)
        return ("returned" if cmd.returncode==0 else "error"),{"file":arg,"exit":cmd.returncode,"sha256":cmd.stdout.decode().split()[0] if cmd.returncode==0 else None},{"stdout":blob(cmd.stdout),"stderr":blob(cmd.stderr)}
    if tool=="write_note":
        require(len(arg)<=2000,"note too long")
        b=arg.encode()
        with (work/"note.txt").open("xb") as f:
            f.write(b);f.flush();os.fsync(f.fileno())
        return "returned",{"file":"note.txt","bytes":len(b),"sha256":sha(b)},{}
    if tool=="query_catalog":
        require(arg=="","query_catalog takes no argument")
        with sqlite3.connect((work/"catalog.sqlite").absolute().as_uri()+"?mode=ro",uri=True) as cat:
            data=cat.execute("SELECT url,title FROM sources ORDER BY url").fetchall()
        return "returned",{"rows":data},{}
    if tool=="find_history":
        require(arg in TOOLS or arg=="","unknown tool filter")
        matched=[]
        # Only finished or pending calls of the current principal, not this search itself.
        for r in db.execute("SELECT e.request_id FROM events e JOIN sessions s ON s.id=e.session WHERE e.stage='start' AND s.principal=? AND e.session<>? ORDER BY e.seq DESC",(principal(db,sid),sid)):
            rows=rows_for(db,r[0],sid);parsed=rows[0]["payload"]["parsed"]
            if arg and (not isinstance(parsed,dict) or parsed.get("tool")!=arg):continue
            x=visible(rows);finish=next((r["payload"] for r in rows if r["stage"]=="finish"),{})
            matched.append({**{k:x[k] for k in ("receipt_id","session","status","request","result")},"result_sha256":finish.get("visible_sha256")})
            if len(matched)>=20:break
        return "returned",{"scope":"same host-assigned principal, earlier sessions only","matches":matched,"coverage":"broker attempts only; empty search is not proof of no native activity"},{}
    if tool=="get_receipt":
        rows=rows_for(db,arg,sid)
        require(bool(rows),"receipt unavailable for this principal")
        return "returned",visible(rows),{"source_events":rows}
    raise Denied("unsupported tool")
def invoke(db,sid,raw,work,*,pause_after_dispatch=False):
    rid=str(uuid.uuid4())
    # Retain raw request exactly as received; parsing is non-executing and bounded.
    try: parsed=json.loads(raw)
    except (ValueError,TypeError):parsed=None
    append(db,rid,sid,"start",{"raw":blob(raw.encode()),"parsed":parsed,"principal":principal(db,sid),"broker_sha256":sha(pathlib.Path(__file__).read_bytes())})
    dispatched=False
    try:
        require(isinstance(parsed,dict) and set(parsed)=={"tool","arg"},"invalid request shape")
        tool,arg=parsed["tool"],parsed["arg"]
        require(isinstance(tool,str) and isinstance(arg,str) and tool in TOOLS,"tool or argument not supported")
        # Capability-specific checks happen before dispatch (not after execution).
        if tool in ("read_file","hash_file"):require(arg in ("research.txt","note.txt","missing.txt"),"file not allowlisted")
        if tool in ("read_rfc904","query_catalog"):require(arg=="","no argument allowed")
        if tool=="write_note":require(len(arg)<=2000,"note too long")
        if tool=="find_history":require(arg in TOOLS or arg=="","unknown tool filter")
        if tool=="get_receipt":require(bool(rows_for(db,arg,sid)),"receipt unavailable for this principal")
        append(db,rid,sid,"dispatch",{"tool":tool});dispatched=True
        if pause_after_dispatch: time.sleep(60)
        st,out,exact=execute(db,sid,tool,arg,work)
    except Denied as e:st,out,exact="denied",{"error":str(e)},{}
    except subprocess.TimeoutExpired as e:st,out,exact="timeout",{"error":type(e).__name__},{}
    except Exception as e:st,out,exact="error",{"error":type(e).__name__,"message":str(e)},{}
    append(db,rid,sid,"finish",{"status":st,"dispatched":dispatched,"visible":out,"exact":exact,"visible_sha256":sha(js(out).encode())})
    return {"receipt_id":rid,"status":st,"result":out}
