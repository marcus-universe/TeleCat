const n=new EventTarget;function r(e,t){const o=t;return n.addEventListener(e,o),()=>n.removeEventListener(e,o)}function s(e,t){n.dispatchEvent(new CustomEvent(e,{detail:t}))}export{s as e,r as o};
