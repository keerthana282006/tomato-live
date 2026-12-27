export const transitions = {
 PLACED: ["ACCEPTED", "CANCELLED"],
 ACCEPTED: ["READY", "CANCELLED"],
 READY: ["PICKED_UP", "CANCELLED"],
 PICKED_UP: ["DELIVERED"]
};
export function canTransition(current,next){return (transitions[current]||[]).includes(next);}
