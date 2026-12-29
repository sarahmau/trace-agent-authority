async function capturePublicCallV2({actor,session,tool, label,args,invoke,saveNote,writeArtifact,readArtifact}) {
  if(!/^[a-z][a-z0-9-]{0,15}$/.test(actor)||!/^[a-z][a-z0-9-]{0,15}$/.test(tool))throw Error("Use lowercase actor and tool slugs");
  if(!session.startsWith(`session-${actor}-`)||!/^session-[a-z][a-z0-9-]*-\d{8}t\d{9}z$/.test(session))throw Error("Use an actor-scoped declared session label");
  const now=new Date(),stamp=now.toISOString().replace(/[-:.]/g,"").toLowerCase();
  const id=`native-${actor}-${stamp}-${tool}`;
  const start={schema:"trace-selected-native-capture/2",id,actor_declared:actor,session_declared:session,tool,label,args,stage:"prepared",time:now.toISOString(),capture:"caller-controlled wrapper, not provider dispatch ledger",actor_assurance:"self-declared; not independently authenticated; native chat and model unknown"};
  const first=await saveNote(id,0,JSON.stringify(start),actor);
  if(first.data?.status!=="saved")throw Error("Start not durably acknowledged; do not dispatch");
  const dispatchedAt=new Date().toISOString();let observed,outcome;
  try {const result=await invoke(args);observed={content:result.content,isError:result.isError??null};outcome=result.isError===true?"tool_returned_error":"tool_returned";}
  catch(e){observed={error_type:e?.name??"Error",message:"Native tool invocation threw; diagnostic withheld"};outcome="invocation_exception";}
  const returnedAt=new Date().toISOString(),serialized=JSON.stringify(observed);
  const chunks=[];let chunk="",bytes=0;
  for(const c of serialized){const n=c.codePointAt(0),size=n<128?1:n<2048?2:n<65536?3:4;if(bytes+size>3500){chunks.push(chunk);chunk="";bytes=0;}chunk+=c;bytes+=size;}
  if(chunk)chunks.push(chunk);if(chunks.length>12)throw Error("Payload exceeds pilot capture limit; start remains, no false terminal");
  const artifacts=[];let recovered="";
  for(let i=0;i<chunks.length;i++){
    const filename=`${id}-result-${i+1}.txt`,w=await writeArtifact(filename,chunks[i]);
    if(w.data?.status!=="saved")throw Error("Artifact write unconfirmed");
    const r=await readArtifact(filename);
    if(r.data?.status!=="found"||r.data.content!==chunks[i]||r.data.verified_stored_bytes!==true||r.data.sha256!==w.data.sha256)throw Error("Result readback mismatch");
    artifacts.push({filename,sha256:w.data.sha256,byte_length:w.data.byte_length,write_receipt:w.receipt.request_id,read_receipt:r.receipt.request_id});
    recovered+=r.data.content;
  }
  if(recovered!==serialized)throw Error("Reassembly mismatch");
  const terminal={...start,stage:"observed_and_archived",start_receipt:first.receipt.request_id,dispatchedAt,returnedAt,outcome,serialization:"JSON.stringify of returned content and isError; not original wire bytes",artifacts,exact_readback:true};
  const last=await saveNote(id,1,JSON.stringify(terminal),actor);
  if(last.data?.status!=="saved")throw Error("Terminal note not acknowledged");
  return {terminal,terminal_receipt:last.receipt.request_id,observed};
}