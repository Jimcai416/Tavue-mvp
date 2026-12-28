import bcrypt from "bcryptjs";

const roles=["admin","reviewer","analyst"];
const emailOK=s=>typeof s==="string" && s.length<=254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s);
const initialized=new WeakSet();
export async function teamTables(db){
  if(initialized.has(db))return;
  await db.batch([
    "CREATE TABLE IF NOT EXISTS console_member (email TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('admin','reviewer','analyst')), revision TEXT NOT NULL, invite TEXT, expires INTEGER, digest TEXT, updated INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS console_session (id TEXT PRIMARY KEY, email TEXT NOT NULL, revision TEXT NOT NULL, expires INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS console_attempt (id TEXT PRIMARY KEY, email TEXT NOT NULL, created INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS console_audit (actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, role TEXT, created INTEGER NOT NULL)"
  ].map(q=>db.prepare(q)));
  initialized.add(db);
}
export async function teamSession(db,id){
  await teamTables(db);
  const member=await db.prepare("SELECT s.id,m.email,m.role FROM console_session s JOIN console_member m ON s.email=m.email AND s.revision=m.revision WHERE s.id=? AND s.expires>? AND m.digest IS NOT NULL").bind(id,Date.now()).first();
  return roles.includes(member?.role)?member:null;
}
export function audit(db,actor,action,target,role,now=Date.now()){
  return db.prepare("INSERT INTO console_audit SELECT ?,?,?,?,? WHERE changes()=1").bind(actor,action,target,role,now);
}

export async function teamAction(env,actor,body,hash,randomToken) {
  const db=env.REVIEW_DB;
  const owner=env.REVIEW_TO.toLowerCase();
  if(actor.role!=="owner"||actor.email!==owner)return {error:"denied"};
  await teamTables(db);
  const {action,role,revision}=body;
  if(action==="list"){
    const members=await db.prepare("SELECT email,role,revision,expires,digest IS NOT NULL AS active FROM console_member ORDER BY updated DESC").all();
    const history=await db.prepare("SELECT actor,action,target,role,created FROM console_audit ORDER BY rowid DESC LIMIT 50").all();
    return {owner,members:members.results,history:history.results};
  }
  const email=typeof body.email==="string"?body.email.trim().toLowerCase():"";
  if(!emailOK(email)||email===owner||!roles.includes(role)||!["invite","reissue","role","remove"].includes(action))return {error:"invalid"};
  const now=Date.now(), next=crypto.randomUUID(), expires=now+86400000;
  const code=randomToken().slice(0,32);
  const invite=await hash(env,"join:"+email+":"+code);
  let change;
  if(action==="invite"){
    change=db.prepare("INSERT INTO console_member(email,role,revision,invite,expires,updated) VALUES (?,?,?,?,?,?) ON CONFLICT(email) DO NOTHING").bind(email,role,next,invite,expires,now);
  }else{
    if(typeof revision!=="string"||revision.length!==36)return {error:"invalid"};
    if(action==="remove")change=db.prepare("DELETE FROM console_member WHERE email=? AND revision=? AND role=?").bind(email,revision,role);
    if(action==="role")change=db.prepare("UPDATE console_member SET role=?,revision=?,updated=? WHERE email=? AND revision=? AND digest IS NOT NULL AND role!=?").bind(role,next,now,email,revision,role);
    if(action==="reissue")change=db.prepare("UPDATE console_member SET invite=?,expires=?,digest=NULL,revision=?,updated=? WHERE email=? AND revision=? AND role=?").bind(invite,expires,next,now,email,revision,role);
  }
  const [result]=await db.batch([change,audit(db,owner,action,email,role,now),
    db.prepare("DELETE FROM console_session WHERE email=? AND NOT EXISTS(SELECT 1 FROM console_member WHERE email=? AND revision=console_session.revision)").bind(email,email)]);
  if(result.meta.changes!==1)return {error:"changed"};
  return action==="invite"||action==="reissue"?{email,code,expires}:{ok:true};
}

// Codes are shared privately by the owner. Never include them in links, logs or list responses.
export async function activate(env,email,code,password,hash){
  if(!emailOK(email)||email===env.REVIEW_TO.toLowerCase()||!/^([a-f0-9]{32})$/.test(code))return false;
  const db=env.REVIEW_DB;
  await teamTables(db);
  const key=await hash(env,"join:"+email+":"+code);
  const member=await db.prepare("SELECT role,revision FROM console_member WHERE email=? AND invite=? AND expires>?").bind(email,key,Date.now()).first();
  if(!member)return false;
  const digest=await bcrypt.hash(await hash(env,"member-password:"+email+":"+password),12);
  const now=Date.now();
  const [saved]=await db.batch([
    db.prepare("UPDATE console_member SET digest=?,revision=?,invite=NULL,expires=NULL,updated=? WHERE email=? AND revision=? AND invite=? AND expires>?")
      .bind(digest,crypto.randomUUID(),now,email,member.revision,key,now),
    audit(db,email,"activate",email,member.role,now)
  ]);
  return saved.meta.changes===1;
}

export async function memberLogin(env,email,password,hash,randomToken,ttl) {
  const db=env.REVIEW_DB, now=Date.now();
  await teamTables(db);
  const member=await db.prepare("SELECT digest,revision FROM console_member WHERE email=? AND digest IS NOT NULL").bind(email).first();
  if(!member)return null;
  const [,attempt]=await db.batch([
    db.prepare("DELETE FROM console_attempt WHERE created<=?").bind(now-900000),
    db.prepare("INSERT INTO console_attempt SELECT ?,?,? WHERE (SELECT COUNT(*) FROM console_attempt WHERE email=?)<8").bind(randomToken(),email,now,email)
  ]);
  if(!attempt.meta.changes)return {limited:true};
  if(password.length>128||!await bcrypt.compare(await hash(env,"member-password:"+email+":"+password),member.digest))return {};
  const token=randomToken(),id=await hash(env,"session:"+token);
  const result=await db.prepare("INSERT INTO console_session SELECT ?,email,revision,? FROM console_member WHERE email=? AND revision=? AND digest=?")
    .bind(id,Date.now()+ttl,email,member.revision,member.digest).run();
  return result.meta.changes===1?{token}:{};
}
