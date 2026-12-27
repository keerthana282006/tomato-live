import {Router} from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import {pool} from "../db.js";
import {auth} from "../middleware.js";
const r=Router();
r.post("/register",async(req,res,next)=>{try{
 const {name,email,password}=req.body||{};
 if(!name||!email||typeof password!=="string"||password.length<8)return res.status(400).json({error:{code:"INVALID_INPUT",message:"Name, email and password (8+ chars) required"}});
 const hash=await bcrypt.hash(password,12);
 const q=await pool.query("INSERT INTO users(name,email,password_hash,role) VALUES($1,$2,$3,'customer') RETURNING id,name,email,role",[name.trim(),email.trim().toLowerCase(),hash]);
 res.status(201).json({message:"Registration successful",user:q.rows[0]});
 }catch(e){if(e.code==="23505")return res.status(409).json({error:{code:"EMAIL_EXISTS",message:"Email already registered"}});next(e)}});
r.post("/login",async(req,res,next)=>{try{
 const {email,password}=req.body||{};const q=await pool.query("SELECT * FROM users WHERE email=$1",[String(email||"").toLowerCase()]);
 if(!q.rowCount||!q.rows[0].password_hash||!await bcrypt.compare(password||"",q.rows[0].password_hash))return res.status(401).json({error:{code:"INVALID_CREDENTIALS",message:"Invalid email or password"}});
 const u=q.rows[0],token=jwt.sign({sub:u.id,role:u.role},process.env.JWT_SECRET,{expiresIn:"1h"});
 res.json({message:"Login successful",token,user:{id:u.id,name:u.name,email:u.email,role:u.role}});
 }catch(e){next(e)}});
r.get("/me",auth,(req,res)=>res.json({user:req.user}));
export default r;
