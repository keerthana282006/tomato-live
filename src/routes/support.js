import {Router} from "express";
import {auth,roles} from "../middleware.js";
import {findCustomerOrder,getRiderLocationFreshness} from "../services/supportTools.js";
import {classifySupportIssue} from "../services/supportClassification.js";
const r=Router();
r.post("/ask",auth,roles("customer","admin"),async(req,res,next)=>{try{
 const {order_id,question=""}=req.body||{};
 const o=await findCustomerOrder(req.user.id,order_id);
 if(!o)return res.status(404).json({error:{code:"ORDER_NOT_FOUND",message:"No matching order was found in the order database."}});
 if(req.user.role==="customer"&&o.customer_id!==req.user.id)return res.status(403).json({error:{code:"FORBIDDEN",message:"Access denied"}});
 let riderLocation=null;
 if(o.rider_id) riderLocation=await getRiderLocationFreshness(o.rider_id);
 const ageMin=Math.max(0,Math.floor((Date.now()-new Date(o.created_at).getTime())/60000));
 const issue=classifySupportIssue({status:o.status,paymentStatus:o.payment_status,riderId:o.rider_id,locationFresh:riderLocation?.fresh??false,ageMinutes:ageMin});
 const classification=issue.classification,details=issue.details;
 const isWhy=/late|delay|why/i.test(question);
 const answer=isWhy
  ? `The recorded order status is ${o.status}. Delay classification: ${classification}. ${details.join(" ")||"No delay cause is recorded in the available order data."}`
  : `Your order status is ${o.status}. `+(riderLocation?.available?`Last recorded rider location: ${riderLocation.lat}, ${riderLocation.lng}.`:(o.rider_id?"A rider is assigned; no location ping is available.":"A rider has not yet been assigned."));
 res.json({order_id:o.id,status:o.status,answer,source:"database_tools",delay_classification:classification,rider_location:riderLocation});
 }catch(e){next(e)}});
export default r;
