import{r as u}from"./jMr_r1T8.js";import"./BASg0_z7.js";import"./B_ocSi-I.js";import"./DlAUqK2U.js";import"#entry";import"./CIeh18EK.js";import"./DLHVyJEa.js";import"./Dx7B2am5.js";function a(e){return e.replace(/\\/g,"\\\\").replace(/([*_`~[\]<>|])/g,"\\$1")}function p(e){return e.replace(/^(\s*)([#>+-]|\d+[.)])(?=\s|$)/,"$1\\$2")}function f(e,n){if(n.code){const s=e.includes("`")?"``":"`";let o=`${s}${s==="``"?` ${e} `:e}${s}`;return n.link&&(o=`[${o}](${n.link})`),o}const t=e.match(/^\s*/)[0],r=e.slice(t.length).match(/\s*$/)[0];let i=a(e.slice(t.length,e.length-r.length));return i?(n.strike&&(i=`~~${i}~~`),n.italic&&(i=`*${i}*`),n.bold&&(i=`**${i}**`),n.underline&&(i=`<u>${i}</u>`),n.highlight&&(i=`<mark>${i}</mark>`),n.link&&(i=`[${i}](${n.link.replace(/\)/g,"%29").replace(/ /g,"%20")})`),`${t}${i}${r}`):e}function c(e,n){let t="";for(const r of e)r.kind==="text"?t+=f(r.text,r.style):r.kind==="break"?t+=`\\
${n}`:t+=`![${a(r.alt)}](${r.src})`;return t}function $(e){return e>0?`${"> ".repeat(e)}`:""}function l(e){switch(e.type){case"heading":return`${"#".repeat(e.level)} ${c(e.inlines,"")}`;case"paragraph":{const n=$(e.quote),t=c(e.inlines,n);return t?`${n}${p(t)}`:`${n}&nbsp;`}case"listItem":{const n=$(e.quote),t="   ".repeat(e.level),r=e.ordered?`${e.number}.`:"-",i=`${n}${t}${" ".repeat(r.length+1)}`;return`${n}${t}${r} ${c(e.inlines,i)}`}case"code":{const n=$(e.quote),t=e.text.includes("```")?"~~~~":"```";return[t,...e.text.split(`
`),t].map(r=>`${n}${r}`).join(`
`)}case"rule":return"---"}}function m(e){const n=[];return e.forEach((t,r)=>{const i=e[r-1],s=t.type==="listItem"&&i?.type==="listItem"&&(i.list===t.list||i.level!==t.level);r>0&&n.push(s?`
`:`

`),n.push(l(t))}),n.join("")}function j(e){return`${e.sections.map(t=>m(u(e,t))).filter(Boolean).join(`

---

`).trim()}
`}export{j as documentToMarkdown};
