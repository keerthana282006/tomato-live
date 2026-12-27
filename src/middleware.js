import jwt from "jsonwebtoken";
import { pool } from "./db.js";
export async function auth(req,res,next){
 try {
  const token=(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
  if(!token) return res.status(401).json({error:{code:"UNAUTHENTICATED",message:"Bearer token required"}});
  const claims=jwt.verify(token,process.env.JWT_SECRET);
  const q=await pool.query("SELECT id,name,email,role FROM users WHERE id=$1",[claims.sub]);
  if(!q.rowCount) return res.status(401).json({error:{code:"INVALID_TOKEN",message:"User no longer exists"}});
  req.user=q.rows[0]; next();
 } catch(e){ if(e.name?.includes("Token")) return res.status(401).json({error:{code:"INVALID_TOKEN",message:"Invalid or expired token"}}); next(e); }
}
export const roles=(...allowed)=>(req,res,next)=>allowed.includes(req.user?.role)?next():res.status(403).json({error:{code:"FORBIDDEN",message:"Insufficient role"}});
export function errorHandler(err,req,res,next){ console.error(err); if(res.headersSent)return next(err); res.status(err.status||500).json({error:{code:err.code||"INTERNAL_ERROR",message:err.status?err.message:"Internal server error"}}); }
