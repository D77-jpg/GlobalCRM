import assert from 'node:assert/strict';
import {test} from 'node:test';
import {freshReplyText,htmlToPlainText} from '../src/utils/text';

test('current Unicode HTML mail survives quote removal without turning customer text into entity notation',()=>{
  const html='<p>请给「白鹭花瓶」报价，总共360件。</p><p>材质用骨瓷，奶白色，尺寸12×28cm。</p><blockquote><p>旧订单500件玻璃杯</p></blockquote>';
  assert.equal(freshReplyText('',html),'请给「白鹭花瓶」报价，总共360件。\n材质用骨瓷，奶白色，尺寸12×28cm。');
  const spanish='<p>El tapizado debe ser gris carbón, para mañana.</p><div class="gmail_quote">Pedido anterior: 9000 piezas</div>';
  assert.equal(freshReplyText(undefined,spanish),'El tapizado debe ser gris carbón, para mañana.');
});

test('HTML numeric and named entities decode once across accents, Asian scripts and astral characters',()=>{
  assert.equal(htmlToPlainText('<p>&#x9aa8;&#X74F7; &#39592;&#29943; &#x1F381; &#127873;</p>'),'骨瓷 骨瓷 🎁 🎁');
  assert.equal(htmlToPlainText('<p>caf&eacute; &hellip; &ndash; &copy; &nbsp; 한글 العربية</p>'),'café … – © 한글 العربية');
  assert.equal(htmlToPlainText('<p>2 &lt; 5 &amp; 10 &gt; 8; &amp;lt;img&amp;gt;</p>'),'2 < 5 & 10 > 8; &lt;img&gt;');
});

test('script/style and quoted old requirements cannot enter the normalized current business text',()=>{
  const html='<style>Product: style noise</style><script>Product: script noise</script><p>Product: 临江礼盒<br>Quantity: 480 pcs</p><div class="protonmail_quote"><p>Product: Old order<br>Quantity: 9000 pcs</p></div>';
  const current=freshReplyText('Product: 临江礼盒\nQuantity: 480 pcs\nProduct: Old order\nQuantity: 9000 pcs',html);
  assert.equal(current,'Product: 临江礼盒\nQuantity: 480 pcs');
  assert(!/script|style|9000|Old order/.test(current));
});
