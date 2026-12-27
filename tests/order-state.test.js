import test from "node:test";
import assert from "node:assert/strict";
import {canTransition} from "../src/services/orderState.js";

test("only documented order transitions are accepted",()=>{
 assert.equal(canTransition("PLACED","ACCEPTED"),true);
 assert.equal(canTransition("ACCEPTED","READY"),true);
 assert.equal(canTransition("READY","PICKED_UP"),true);
 assert.equal(canTransition("PICKED_UP","DELIVERED"),true);
 assert.equal(canTransition("PLACED","DELIVERED"),false);
 assert.equal(canTransition("DELIVERED","CANCELLED"),false);
 assert.equal(canTransition("READY","ACCEPTED"),false);
});
test("cancellation is limited to pre-pickup states",()=>{
 assert.equal(canTransition("PLACED","CANCELLED"),true);
 assert.equal(canTransition("ACCEPTED","CANCELLED"),true);
 assert.equal(canTransition("READY","CANCELLED"),true);
 assert.equal(canTransition("PICKED_UP","CANCELLED"),false);
});
