import express from "express";import cors from "cors";import helmet from "helmet";import morgan from "morgan";import rateLimit from "express-rate-limit";import swaggerUi from "swagger-ui-express";
import authRoutes from "./routes/auth.js";import orderRoutes from "./routes/orders.js";import riderRoutes from "./routes/riders.js";import paymentRoutes from "./routes/payments.js";import evalRoutes from "./routes/eval.js";import supportRoutes from "./routes/support.js";import {errorHandler} from "./middleware.js";
const app=express();app.use(helmet());app.use(cors());app.use(morgan("dev"));app.use("/api",rateLimit({windowMs:60_000,limit:Number(process.env.API_RATE_LIMIT||20000),standardHeaders:true,legacyHeaders:false}));app.use(express.json({limit:"1mb",verify:(req,res,b)=>{req.rawBody=b.toString("utf8")}}));
app.get("/",(req,res)=>res.json({service:"Tomato Live API",docs:"/docs",health:"/api/health"}));
app.get("/api/health",(req,res)=>res.json({success:true,message:"Tomato Live backend is running",service:"Tomato Live API",timestamp:new Date().toISOString()}));
const spec={openapi:"3.0.3",info:{title:"Tomato Live API",version:"2.1.0"},servers:[{url:process.env.API_BASE_URL||"http://localhost:3000"}],components:{securitySchemes:{bearerAuth:{type:"http",scheme:"bearer",bearerFormat:"JWT"}}},paths:{
 "/api/eval/actors":{post:{summary:"Create evaluator actors",requestBody:{required:true,content:{"application/json":{schema:{type:"object",required:["riders","restaurants","customers","near"],properties:{riders:{type:"integer"},restaurants:{type:"integer"},customers:{type:"integer"},near:{type:"object",properties:{lat:{type:"number"},lng:{type:"number"}}},rider_capacity:{type:"integer"}}}}}},responses:{"201":{description:"Actors created"}}}},
 "/api/orders":{post:{summary:"Create idempotent order",security:[{bearerAuth:[]}],parameters:[{in:"header",name:"Idempotency-Key",required:true,schema:{type:"string"}}],responses:{"201":{description:"Order created"}}}},
 "/api/orders/{id}/status":{post:{summary:"Transition order state",security:[{bearerAuth:[]}],parameters:[{in:"path",name:"id",required:true,schema:{type:"string"}}],responses:{"200":{description:"Status updated"}}}},
 "/api/riders/{id}/location":{post:{summary:"Ingest rider GPS ping",security:[{bearerAuth:[]}],responses:{"200":{description:"Location stored"}}}},
 "/api/riders/{id}/offers":{get:{summary:"List rider offers",security:[{bearerAuth:[]}],responses:{"200":{description:"Offers"}}}},
 "/api/riders/{id}/offers/{offerId}/accept":{post:{summary:"Accept rider offer",security:[{bearerAuth:[]}],responses:{"200":{description:"Offer accepted"}}}},
 "/api/orders/{id}":{get:{summary:"Get order",security:[{bearerAuth:[]}],responses:{"200":{description:"Order"}}}},
 "/api/orders/{id}/track":{get:{summary:"Track order using SSE",security:[{bearerAuth:[]}],responses:{"200":{description:"text/event-stream"}}}},
 "/api/payments/webhook":{post:{summary:"Signed payment webhook",responses:{"200":{description:"Webhook accepted"}}}},
 "/api/support/ask":{post:{summary:"Order support and delay classification",security:[{bearerAuth:[]}],responses:{"200":{description:"Grounded support answer"}}}}
}};app.use("/docs",swaggerUi.serve,swaggerUi.setup(spec));
app.use("/api/auth",authRoutes);app.use("/api/orders",orderRoutes);app.use("/api/riders",riderRoutes);app.use("/api/payments",paymentRoutes);app.use("/api/eval",evalRoutes);app.use("/api/support",supportRoutes);
app.use((req,res)=>res.status(404).json({error:{code:"NOT_FOUND",message:`Route ${req.method} ${req.path} not found`}}));app.use(errorHandler);
export default app;
