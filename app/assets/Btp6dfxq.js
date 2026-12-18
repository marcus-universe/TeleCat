import{j as u}from"./DauMlKkU.js";import"#entry";import"./CGxgmpn5.js";import"./OVJ7KmJ6.js";import"./DlAUqK2U.js";import"./DUlXqXQk.js";import"./BC6EpRuq.js";import"./BmFJy3zc.js";import"./DR4RwkQW.js";function a(e){return e.replace(/\\/g,"\\\\").replace(/([*_`~[\]<>|])/g,"\\$1")}function p(e){return e.replace(/^(\s*)([#>+-]|\d+[.)])(?=\s|$)/,"$1\\$2")}function f(e,n){if(n.code){const o=e.includes("`")?"``":"`";let s=`${o}${o==="``"?` ${e} `:e}${o}`;return n.link&&(s=`[${s}](${n.link})`),s}const t=e.match(/^\s*/)[0],r=e.slice(t.length).match(/\s*$/)[0];let i=a(e.slice(t.length,e.length-r.length));return i?(n.strike&&(i=`~~${i}~~`),n.italic&&(i=`*${i}*`),n.bold&&(i=`**${i}**`),n.underline&&(i=`<u>${i}</u>`),n.highlight&&(i=`<mark>${i}</mark>`),n.link&&(i=`[${i}](${n.link.replace(/\)/g,"%29").replace(/ /g,"%20")})`),`${t}${i}${r}`):e}function c(e,n){let t="";for(const r of e)r.kind==="text"?t+=f(r.text,r.style):r.kind==="break"?t+=`\\
${n}`:t+=`![${a(r.alt)}](${r.src})`;return t}function $(e){return e>0?`${"> ".repeat(e)}`:""}function l(e){switch(e.type){case"heading":return`${"#".repeat(e.level)} ${c(e.inlines,"")}`;case"paragraph":{const n=$(e.quote),t=c(e.inlines,n);return t?`${n}${p(t)}`:`${n}&nbsp;`}case"listItem":{const n=$(e.quote),t="   ".repeat(e.level),r=e.ordered?`${e.number}.`:"-",i=`${n}${t}${" ".repeat(r.length+1)}`;return`${n}${t}${r} ${c(e.inlines,i)}`}case"code":{const n=$(e.quote),t=e.text.includes("```")?"~~~~":"```";return[t,...e.text.split(`
`),t].map(r=>`${n}${r}`).join(`
`)}case"rule":return"---"}}function m(e){const n=[];return e.forEach((t,r)=>{const i=e[r-1],o=t.type==="listItem"&&i?.type==="listItem"&&(i.list===t.list||i.level!==t.level);r>0&&n.push(o?`
`:`

`),n.push(l(t))}),n.join("")}function w(e){return`${e.sections.map(t=>m(u(e,t))).filter(Boolean).join(`

---

`).trim()}
`}export{w as documentToMarkdown};
