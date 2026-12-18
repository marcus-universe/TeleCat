import{s as D,y as U,a as x,z as E,l as Q,i as A,c as J}from"./xJt4XMi7.js";import"./Cb2Fpfg7.js";import"./DlAUqK2U.js";import"#entry";import"./CChTNWzB.js";import"./DmpykAao.js";import"./0BJW2U-_.js";import"./BvtfX8dC.js";import"./DEGpeE0a.js";import"./CEEfzUKR.js";import"./DwQMhYpC.js";import"./D8xuF2qb.js";import"./CmedEhQx.js";import"./CCUx4h9j.js";const b=['xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"','xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"','xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"','xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"','xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"','xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"','xmlns:xlink="http://www.w3.org/1999/xlink"','xmlns:dc="http://purl.org/dc/elements/1.1/"','xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0"','xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"','xmlns:loext="urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0"'].join(" "),W=604,H=2.54/96;function d(m){return m.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/[\u0000-\u0008\v\f\u000E-\u001F]/g,"")}function w(m){return d(m).replace(/\t/g,"<text:tab/>").replace(/ {2,}/g,f=>` <text:s text:c="${f.length-1}"/>`).replace(/^ /,"<text:s/>")}async function re(m){const f=new Map,v=[],g=[],h=new Map,_={},k=[];let T=0;function X(e){const l=e.highlight?J(e.highlight):null,t=JSON.stringify([e.bold,e.italic,e.underline||!!e.link,e.strike,e.code,l,!!e.link]);let s=f.get(t);if(s)return s;s=`T${f.size+1}`,f.set(t,s);const o=[e.bold?'fo:font-weight="bold" style:font-weight-asian="bold" style:font-weight-complex="bold"':"",e.italic?'fo:font-style="italic" style:font-style-asian="italic" style:font-style-complex="italic"':"",e.underline||e.link?'style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"':"",e.strike?'style:text-line-through-style="solid" style:text-line-through-type="single"':"",e.code?'style:font-name="Mono"':"",e.link?'fo:color="#0563c1"':"",l?`fo:background-color="#${l.toLowerCase()}"`:e.code?'fo:background-color="#f1f1f1"':""].filter(Boolean).join(" ");return v.push(`<style:style style:name="${s}" style:family="text"><style:text-properties ${o}/></style:style>`),s}function S(e,l){const t=e*100+(l==="Preformatted_20_Text"?1:0);let s=h.get(t);return s||(s=`PQ${h.size+1}`,h.set(t,s),g.push(`<style:style style:name="${s}" style:family="paragraph" style:parent-style-name="${l}"><style:paragraph-properties fo:margin-left="${(e*1).toFixed(2)}cm" fo:padding-left="0.3cm" fo:border-left="0.06cm solid #b4b4c8"/></style:style>`),s)}function B(e){const l=`PB_${e}`;return g.some(t=>t.includes(`style:name="${l}"`))||g.push(`<style:style style:name="${l}" style:family="paragraph" style:parent-style-name="${e}"><style:paragraph-properties fo:break-before="page"/></style:style>`),l}async function $(e){let l="";for(const t of e)if(t.kind==="break")l+="<text:line-break/>";else if(t.kind==="image"){const s=await Q(t.src);if(!s){t.alt&&(l+=`[${d(t.alt)}]`);continue}const o=A(t,s,W),n=`Pictures/image${++T}.${s.type==="png"?"png":"jpg"}`;_[n]=s.bytes,k.push(`<manifest:file-entry manifest:full-path="${n}" manifest:media-type="image/${s.type==="png"?"png":"jpeg"}"/>`),l+=`<draw:frame draw:name="Image${T}" text:anchor-type="as-char" svg:width="${(o.width*H).toFixed(3)}cm" svg:height="${(o.height*H).toFixed(3)}cm" draw:z-index="0"><draw:image xlink:href="${n}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${t.alt?`<svg:title>${d(t.alt)}</svg:title>`:""}</draw:frame>`}else{let o=Object.values(t.style).some(Boolean)?`<text:span text:style-name="${X(t.style)}">${w(t.text)}</text:span>`:w(t.text);t.style.link&&(o=`<text:a xlink:type="simple" xlink:href="${d(t.style.link)}">${o}</text:a>`),l+=o}return l}const a=[];let r=[];const u=e=>{for(;r.length>e;)a.push("</text:list-item></text:list>"),r.pop()};let L=performance.now()+50;for(const[e,l]of m.sections.entries()){const t=D(m,l);let s=m.pageBreaks&&e>0;const o=n=>s?(s=!1,B(n)):n;!t.length&&s&&a.push(`<text:p text:style-name="${o("Standard")}"/>`);for(const n of t){switch(n.type!=="listItem"&&u(0),n.type){case"heading":a.push(`<text:h text:style-name="${o(`Heading_20_${n.level}`)}" text:outline-level="${n.level}">${await $(n.inlines)}</text:h>`);break;case"paragraph":{const i=n.quote?S(n.quote,"Quotations"):"Text_20_body";a.push(`<text:p text:style-name="${o(i)}">${await $(n.inlines)}</text:p>`);break}case"code":{const i=n.quote?S(n.quote,"Preformatted_20_Text"):"Preformatted_20_Text";for(const[p,c]of n.text.split(`
`).entries())a.push(`<text:p text:style-name="${p===0?o(i):i}">${w(c)}</text:p>`);break}case"rule":a.push(`<text:p text:style-name="${o("Horizontal_20_Line")}"/>`);break;case"listItem":{const i=n.level+1,p=r[i-1];if(p&&(p.ordered!==n.ordered||p.list!==n.list)&&u(i-1),r.length>=i)u(i),a.push("</text:list-item><text:list-item>");else for(;r.length<i;){const c=r.length===i-1,j=c?n.ordered:!1,C=j?"LNumbers":"LBullets";r.length===0?a.push(`<text:list text:style-name="${C}"><text:list-item>`):a.push(`<text:list${c?` text:style-name="${C}"`:""}><text:list-item>`),r.push({ordered:j,list:c?n.list:-1})}a.push(`<text:p text:style-name="${o("List_20_Contents")}">${await $(n.inlines)}</text:p>`);break}}performance.now()>=L&&(await U(),L=performance.now()+50)}u(0)}r=[];const z=e=>Array.from({length:10},(l,t)=>{const s=t+1,o=`<style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="${(s*.9).toFixed(2)}cm" fo:text-indent="-0.5cm" fo:margin-left="${(s*.9).toFixed(2)}cm"/></style:list-level-properties>`;return e?`<text:list-level-style-number text:level="${s}" style:num-suffix="." style:num-format="${["1","a","i"][t%3]}">${o}</text:list-level-style-number>`:`<text:list-level-style-bullet text:level="${s}" text:bullet-char="${["•","◦","▪"][t%3]}">${o}</text:list-level-style-bullet>`}).join(""),F=`<office:font-face-decls>
		<style:font-face style:name="Sans" svg:font-family="'Liberation Sans', Arial, Helvetica, sans-serif" style:font-family-generic="swiss"/>
		<style:font-face style:name="Mono" svg:font-family="'Liberation Mono', Consolas, 'Courier New', monospace" style:font-family-generic="modern" style:font-pitch="fixed"/>
	</office:font-face-decls>`,y=(e,l)=>`<style:style style:name="Heading_20_${e}" style:display-name="Heading ${e}" style:family="paragraph" style:parent-style-name="Heading" style:next-style-name="Text_20_body" style:default-outline-level="${e}" style:class="text"><style:text-properties fo:font-size="${l}" fo:font-weight="bold" style:font-weight-asian="bold" style:font-weight-complex="bold"${e===6?' fo:font-style="italic"':""}/></style:style>`,M=`<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles ${b} office:version="1.3">
	${F}
	<office:styles>
		<style:default-style style:family="paragraph">
			<style:paragraph-properties fo:hyphenation-ladder-count="no-limit" style:writing-mode="page"/>
			<style:text-properties style:font-name="Sans" fo:font-size="12pt" fo:language="de" fo:country="DE" fo:hyphenate="false"/>
		</style:default-style>
		<style:style style:name="Standard" style:family="paragraph" style:class="text"/>
		<style:style style:name="Text_20_body" style:display-name="Text body" style:family="paragraph" style:parent-style-name="Standard" style:class="text">
			<style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="0.25cm" fo:line-height="120%"/>
		</style:style>
		<style:style style:name="Heading" style:family="paragraph" style:parent-style-name="Standard" style:next-style-name="Text_20_body" style:class="text">
			<style:paragraph-properties fo:margin-top="0.6cm" fo:margin-bottom="0.25cm" fo:keep-with-next="always"/>
			<style:text-properties fo:color="#1f1f2e"/>
		</style:style>
		${y(1,"20pt")}${y(2,"16pt")}${y(3,"14pt")}${y(4,"13pt")}${y(5,"12pt")}${y(6,"12pt")}
		<style:style style:name="Quotations" style:family="paragraph" style:parent-style-name="Text_20_body" style:class="html">
			<style:text-properties fo:font-style="italic" fo:color="#4a4a5a"/>
		</style:style>
		<style:style style:name="Preformatted_20_Text" style:display-name="Preformatted Text" style:family="paragraph" style:parent-style-name="Standard" style:class="html">
			<style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="0cm" fo:background-color="#f4f4f6" fo:padding-left="0.2cm"/>
			<style:text-properties style:font-name="Mono" fo:font-size="10pt"/>
		</style:style>
		<style:style style:name="List_20_Contents" style:display-name="List Contents" style:family="paragraph" style:parent-style-name="Text_20_body" style:class="html">
			<style:paragraph-properties fo:margin-bottom="0.1cm"/>
		</style:style>
		<style:style style:name="Horizontal_20_Line" style:display-name="Horizontal Line" style:family="paragraph" style:parent-style-name="Standard" style:class="html">
			<style:paragraph-properties fo:margin-top="0.2cm" fo:margin-bottom="0.4cm" fo:border-bottom="0.03cm solid #b4b4c8" fo:padding="0cm"/>
			<style:text-properties fo:font-size="6pt"/>
		</style:style>
		<style:style style:name="Footer" style:family="paragraph" style:parent-style-name="Standard" style:class="extra">
			<style:paragraph-properties fo:text-align="center"/>
			<style:text-properties fo:font-size="9pt" fo:color="#80808c"/>
		</style:style>
		<text:list-style style:name="LBullets">${z(!1)}</text:list-style>
		<text:list-style style:name="LNumbers">${z(!0)}</text:list-style>
	</office:styles>
	<office:automatic-styles>
		<style:page-layout style:name="pm1">
			<style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin-top="2cm" fo:margin-bottom="1.5cm" fo:margin-left="2.5cm" fo:margin-right="2.5cm" style:print-orientation="portrait"/>
			<style:footer-style><style:header-footer-properties fo:min-height="0.6cm" fo:margin-top="0.4cm"/></style:footer-style>
		</style:page-layout>
	</office:automatic-styles>
	<office:master-styles>
		<style:master-page style:name="Standard" style:page-layout-name="pm1">
			<style:footer><text:p text:style-name="Footer"><text:page-number text:select-page="current">1</text:page-number> / <text:page-count>1</text:page-count></text:p></style:footer>
		</style:master-page>
	</office:master-styles>
</office:document-styles>`,q=`<?xml version="1.0" encoding="UTF-8"?>
<office:document-content ${b} office:version="1.3">
	${F}
	<office:automatic-styles>
		${v.join(`
		`)}
		${g.join(`
		`)}
	</office:automatic-styles>
	<office:body>
		<office:text>
			${a.join(`
			`)||"<text:p/>"}
		</office:text>
	</office:body>
</office:document-content>`,I=`<?xml version="1.0" encoding="UTF-8"?>
<office:document-meta ${b} office:version="1.3">
	<office:meta>
		<dc:title>${d(m.title)}</dc:title>
		<meta:generator>TeleCat</meta:generator>
		<meta:creation-date>${new Date().toISOString().slice(0,19)}</meta:creation-date>
	</office:meta>
</office:document-meta>`,N=`<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">
	<manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.text"/>
	<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
	<manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
	<manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>
	${k.join(`
	`)}
</manifest:manifest>`,P={mimetype:[x("application/vnd.oasis.opendocument.text"),{level:0}],"content.xml":x(q),"styles.xml":x(M),"meta.xml":x(I),"META-INF/manifest.xml":x(N)};for(const[e,l]of Object.entries(_))P[e]=[l,{level:0}];const O=E(P,{level:6});return new Blob([O],{type:"application/vnd.oasis.opendocument.text"})}export{re as documentToOdt};
