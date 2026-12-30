import assert from 'node:assert/strict';
import test from 'node:test';
import { householdGoodsMotorCarrierFromSaferHtml } from './safer-authority-html';

const cell = (body: string) =>
  `<TH><A class="querylabel" href="saferhelp.aspx#OOS">Operating Authority Status:</A></TH><TD class="queryfield">${body}</TD>`;

test('SAFER household-goods authority ignores the property-except line', () => {
  const html = cell(
    'AUTHORIZED FOR: <br> Motor Carrier of Property (Except Household Goods) <br> Motor Carrier of Household Goods <br>'
  );
  assert.equal(householdGoodsMotorCarrierFromSaferHtml(html), true);
  assert.equal(
    householdGoodsMotorCarrierFromSaferHtml(
      cell('AUTHORIZED FOR: <br> Motor Carrier of Property (Except Household Goods) <br>')
    ),
    false
  );
  assert.equal(householdGoodsMotorCarrierFromSaferHtml('<html>no authority cell</html>'), null);
});
