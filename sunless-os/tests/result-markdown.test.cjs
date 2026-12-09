const {test}=require('node:test');
const assert=require('node:assert/strict');
const md=require('../result-markdown.js');

test('headings, emphasis, nested lists and reference links render semantically',()=>{
 const html=md.render('# Result\n\n**Verified** and *checked*.\n\n1. First\n   - Nested\n2. Second\n\n[Evidence][source]\n\n[source]: https://example.com/report');
 assert.match(html,/<h4>Result<\/h4>/);assert.match(html,/<strong>Verified<\/strong>/);assert.match(html,/<em>checked<\/em>/);
 assert.match(html,/<ol>/);assert.match(html,/<ul>/);assert.match(html,/<li>Nested<\/li>/);
 assert.match(html,/data-result-url="https:\/\/example.com\/report"/);
 assert.doesNotMatch(html,/<h[123]>/);
});
test('local paths with spaces decode only in explicit bridge metadata',()=>{
 const html=md.render('[Screenshot](</Users/example/Project Files/result.png>)');
 assert.match(html,/<a href="#" data-result-path="\/Users\/example\/Project Files\/result.png">Screenshot<\/a>/);
 assert.deepEqual(md.linkTarget('/tmp/a%20b%2520.txt'),{kind:'local',path:'/tmp/a b%20.txt'});
 assert.equal(md.linkTarget('/%2fhost/file'),null);assert.equal(md.linkTarget('/tmp/a%00b'),null);assert.equal(md.linkTarget('/tmp/%ZZ'),null);
});
test('HTML stays text and code fences preserve their contents',()=>{
 const html=md.render('<script>alert(1)</script>\n\n<img src=x onerror="alert(2)">\n\n```html\n<button onclick="evil()">Test</button>\n```');
 assert.doesNotMatch(html,/<script|<img|<button/);assert.match(html,/&lt;script&gt;/);assert.match(html,/<pre><code class="language-html">/);
 assert.match(html,/&lt;button onclick=&quot;evil\(\)&quot;&gt;/);
});
test('executable, protocol-relative and custom links cannot become active',()=>{
 for(const url of ['javascript:alert(1)','JaVaScRiPt:alert(1)','vbscript:evil','data:text/html,evil','file:///tmp/a','//example.com/a','custom:thing','https:\\example.com','https:example.com','/tmp/a\\b']){
  assert.equal(md.linkTarget(url),null,url);
  assert.doesNotMatch(md.render(`[Open](${url})`),/<a\b/,url);
 }
 assert.doesNotMatch(md.render('[Open](javascript&#58;alert%281%29)'),/<a\b/);
});
test('external link attributes are escaped and supported schemes remain usable',()=>{
 const html=md.render('[Web](https://example.com?q=%22&x=1 "A & B") and [Mail](mailto:hello@example.com)');
 assert.match(html,/href="https:\/\/example.com\?q=%22&amp;x=1"/);assert.match(html,/title="A &amp; B"/);
 assert.match(html,/rel="noopener noreferrer"/);assert.match(html,/data-result-url="mailto:hello@example.com"/);
});
test('external links reject credentials and encoded control characters',()=>{
 for(const url of ['https://user:password@example.com/report','https://user@example.com','https://example.com/%00','https://example.com/%0A','https://example.com/%7F','https://example.com/%5Cpath','mailto:hello@example.com?body=hello%0Aworld']){
  assert.equal(md.linkTarget(url),null,url);
  assert.doesNotMatch(md.render(`[Open](${url})`),/<a\b/,url);
 }
 assert.equal(md.linkTarget('https://example.com/%ZZ'),null);
 assert.deepEqual(md.linkTarget('https://example.com/a%20b'),{kind:'external',url:'https://example.com/a%20b'});
});
test('images become links without embedded resource loading',()=>{
 const html=md.render('![Screen **one**](https://example.com/image.png) ![Local](</Users/example/My Folder/a.png>)');
 assert.doesNotMatch(html,/<img|\ssrc=/);assert.match(html,/>Screen one<\/a>/);assert.match(html,/data-result-path="\/Users\/example\/My Folder\/a.png"/);
 const linkedImage=md.render('[![Preview](https://example.com/image.png)](https://example.com/report)');
 assert.equal((linkedImage.match(/<a /g)||[]).length,1);assert.match(linkedImage,/>Preview<\/a>/);
});
test('tables, blockquotes and fenced Markdown remain ordinary safe markup',()=>{
 const html=md.render('> A finding\n\n| Check | Result |\n| --- | --- |\n| Capture | Pass |\n\n```markdown\n# Literal heading\n```');
 assert.match(html,/<blockquote>/);assert.match(html,/<table>/);assert.match(html,/<td>Pass<\/td>/);assert.match(html,/# Literal heading/);
});
test('formatting does not change the original stored response',()=>{
 const original='### Exact\r\n\r\n- **Result** with [link](https://example.com).\n';
 const record={resultCaptures:[{text:original,sha256:'stored-digest'}]};const before=JSON.stringify(record);
 md.render(record.resultCaptures[0].text);assert.equal(JSON.stringify(record),before);assert.equal(record.resultCaptures[0].text,original);
});
