const ids = ['purchaseCost', 'domesticShipping', 'internationalShipping', 'acquisitionCost', 'returnsReserve', 'commissionRate'];
const examples = { purchaseCost:20, domesticShipping:6, internationalShipping:67, acquisitionCost:0, returnsReserve:10, commissionRate:9, profitRate:35 };
const currencies = {
  USD: { name: '美元', symbol: '$', example: '6.7' },
  EUR: { name: '欧元', symbol: '€', example: '7.8' },
  GBP: { name: '英镑', symbol: '£', example: '9.1' },
  JPY: { name: '日元', symbol: 'JP¥', example: '0.045' }
};
const manualRates = {};
const liveRates = {};
const refreshInterval = 30 * 60 * 1000;
let pendingRate;
let refreshTimer;
const $ = (id) => document.getElementById(id);
const number = (id) => Math.max(0, Number($(id).value) || 0);
const clean = (value, digits = 2) => Number(value.toFixed(digits)).toString();
const money = (value, symbol = '¥') => `${symbol}${Number(value).toFixed(1)}`;
const percent = (value) => `${clean(value, 1)}%`;
const foreignMoney = (amount, data) => {
  if (!data.exchange) return '—';
  const { symbol } = currencies[data.currency];
  return data.currency === 'JPY' ? `${symbol}${amount.toFixed(0)}` : money(amount, symbol);
};

function changeExchangeMode() {
  clearInterval(refreshTimer);
  pendingRate?.abort();
  const currency = $('currency').value;
  const automatic = $('autoExchange').checked;
  $('exchangeRate').disabled = automatic;
  $('exchangeCurrency').textContent = currency;
  if (automatic) {
    refreshExchange();
    refreshTimer = setInterval(refreshExchange, refreshInterval);
  } else {
    $('exchangeRate').value = manualRates[currency] ?? currencies[currency].example;
    updateManualStatus();
    update();
  }
}

function updateManualStatus() {
  const currency = $('currency').value;
  const status = $('exchangeStatus');
  if (!number('exchangeRate')) {
    status.textContent = '请输入大于 0 的汇率';
  } else {
    status.textContent = manualRates[currency] === undefined ? '示例汇率，可手动修改' : '手动汇率';
  }
}

async function refreshExchange() {
  pendingRate?.abort();
  const request = new AbortController();
  pendingRate = request;
  const currency = $('currency').value;
  const status = $('exchangeStatus');
  const previous = liveRates[currency];
  $('exchangeRate').value = previous?.rate ?? '';
  status.textContent = '正在获取参考汇率…';
  update();

  const timeout = setTimeout(() => request.abort(), 10000);
  const isCurrent = () => pendingRate === request && $('autoExchange').checked;
  try {
    const response = await fetch(`https://api.frankfurter.dev/v2/rate/${currency}/CNY`, { signal: request.signal });
    if (!response.ok) throw new Error('Exchange rate request failed');
    const { rate, date, base, quote } = await response.json();
    if (base !== currency || quote !== 'CNY' || !Number.isFinite(rate) || rate <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new Error('Invalid exchange rate');
    }
    if (!isCurrent()) return;
    liveRates[currency] = { rate, date };
    $('exchangeRate').value = rate;
    status.textContent = `Frankfurter 参考汇率 · ${date}`;
    update();
  } catch {
    if (!isCurrent()) return;
    status.textContent = previous
      ? `更新失败，沿用 ${previous.date} 汇率`
      : '获取失败，可关闭自动更新后手动填写';
  } finally {
    clearTimeout(timeout);
  }
}

function getData() {
  const purchase = number('purchaseCost');
  const domestic = number('domesticShipping');
  const international = number('internationalShipping');
  const acquisition = number('acquisitionCost');
  const reserve = number('returnsReserve');
  const commission = number('commissionRate') / 100;
  const exchange = number('exchangeRate');
  const currency = $('currency').value;
  const profit = Math.max(0, Number($('profitRateInput').value) || 0) / 100;
  return { purchase, domestic, international, acquisition, reserve, commission, currency, exchange, profit, fixed: purchase + domestic + international + acquisition + reserve };
}

function calculate(data, profit = data.profit) {
  const denominator = 1 - (data.commission + profit);
  if (denominator <= Number.EPSILON) return null;
  const price = data.fixed / denominator;
  return { price, profit: price * profit, grossMargin: price ? (price - data.purchase) / price : null, denominator };
}

function updateTable(data) {
  const rates = Array.from({ length: 18 }, (_, index) => (index + 1) * 5);
  const active = Number($('profitRateInput').value);
  $('rateTableBody').innerHTML = rates.map(rate => {
    const result = calculate(data, rate / 100);
    const selected = active === rate ? 'active' : '';
    if (!result) return `<tr data-rate="${rate}" class="unavailable ${selected}"><td>${rate}%</td><td colspan="4">抽佣与利润率合计 ≥ 100%</td></tr>`;
    return `<tr data-rate="${rate}" class="${selected}"><td>${rate}%</td><td class="price-cny">${money(result.price)}</td><td class="price-usd">${foreignMoney(result.price / data.exchange, data)}</td><td class="profit-col">${money(result.profit)}</td><td class="profit-col">${foreignMoney(result.profit / data.exchange, data)}</td></tr>`;
  }).join('');
}

function update() {
  const data = getData();
  const result = calculate(data);
  const { name } = currencies[data.currency];
  $('foreignPriceLabel').textContent = `售价（${name}）`;
  $('tableForeignPrice').textContent = `售价（${name}）`;
  $('tableForeignProfit').textContent = `利润（${name}）`;
  const totalRate = (data.commission + data.profit) * 100;
  const badge = $('statusBadge');
  const invalid = !result;
  $('invalidState').hidden = !invalid;
  $('resultContent').hidden = invalid;
  badge.className = `status-badge ${invalid ? 'error' : totalRate > 70 ? 'warning' : ''}`;
  badge.textContent = invalid ? '无法计算' : totalRate > 70 ? '费率偏高' : '计算正常';
  if (result) {
    $('priceCny').textContent = money(result.price);
    $('priceForeign').textContent = foreignMoney(result.price / data.exchange, data);
    $('profitCny').textContent = money(result.profit);
    $('profitForeign').textContent = foreignMoney(result.profit / data.exchange, data);
    $('fixedCost').textContent = money(data.fixed);
    $('grossMargin').textContent = result.grossMargin === null ? '—' : percent(result.grossMargin * 100);
  }
  const c = clean(data.commission, 6);
  const p = clean(data.profit, 6);
  $('formulaValues').textContent = `单品售价 = ${clean(data.purchase)} + ${clean(data.domestic)} + ${clean(data.international)} + 单品售价 × ${c} + ${clean(data.acquisition)} + ${clean(data.reserve)} + 单品售价 × ${p}`;
  $('formulaFixed').textContent = `单品售价 = ${clean(data.fixed)} + 单品售价 × ${c} + 单品售价 × ${p}`;
  $('formulaRearrange').textContent = `单品售价 = ${clean(data.fixed)} ÷ (1 − ${c} − ${p})`;
  const converted = result && data.exchange ? ` ≈ ${foreignMoney(result.price / data.exchange, data)}` : '';
  $('formulaFinal').textContent = result
    ? `单品售价 = ${clean(data.fixed)} ÷ ${clean(result.denominator, 6)} ≈ ${money(result.price)}${converted}（利润率 ${percent(data.profit * 100)}）`
    : '分母小于或等于 0，无法按当前费率计算售价。';
  updateTable(data);
}

ids.forEach(id => $(id).addEventListener('input', update));
$('profitRateSlider').addEventListener('input', (e) => { $('profitRateInput').value = e.target.value; update(); });
$('profitRateInput').addEventListener('input', (event) => {
  const input = event.target;
  const value = Math.max(0, Math.min(Number(input.max), Number(input.value) || 0));
  if (input.value && Number(input.value) !== value) input.value = value;
  $('profitRateSlider').value = value;
  update();
});
$('currency').addEventListener('change', changeExchangeMode);
$('autoExchange').addEventListener('change', changeExchangeMode);
$('exchangeRate').addEventListener('input', () => {
  manualRates[$('currency').value] = $('exchangeRate').value;
  updateManualStatus();
  update();
});
$('resetButton').addEventListener('click', () => {
  ids.forEach(id => { $(id).value = examples[id]; });
  $('profitRateInput').value = examples.profitRate;
  $('profitRateSlider').value = examples.profitRate;
  $('currency').value = 'USD';
  $('autoExchange').checked = false;
  Object.keys(manualRates).forEach(currency => { delete manualRates[currency]; });
  changeExchangeMode();
});
$('rateTableBody').addEventListener('click', (event) => { const row = event.target.closest('tr[data-rate]'); if (!row) return; $('profitRateInput').value = row.dataset.rate; $('profitRateSlider').value = row.dataset.rate; update(); });
changeExchangeMode();
