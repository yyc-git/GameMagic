/**
 * Block: assertLogs
 *
 * 断言 window.__E2E_LOG__ 中存在期望条目。
 *
 * 参数：player（默认 0）, expect: Array<{ type, api?, msg?, contains? }>
 * deps: ['browser']
 */

module.exports = {
  name: 'assertLogs',
  deps: ['browser'],

  async run(ctx, params) {
    const player = params.player || 0;
    const expect = params.expect;
    const page = ctx.pages[player];
    const label = `P${player + 1}`;

    if (!expect || !Array.isArray(expect) || expect.length === 0) {
      throw new Error('assertLogs block requires "expect" array parameter');
    }

    const assertScript = `
      (function() {
        var logs = window.__E2E_LOG__ || [];
        var expect = ${JSON.stringify(expect)};
        var unmatched = [];
        for (var e = 0; e < expect.length; e++) {
          var exp = expect[e];
          var found = false;
          for (var i = 0; i < logs.length; i++) {
            var entry = logs[i];
            if (entry.type !== exp.type) continue;
            if (exp.api) {
              if (entry.type !== 'api_call' && entry.type !== 'api_return') continue;
              if (entry.api !== exp.api) continue;
            }
            if (exp.msg) {
              if (entry.type !== 'server_msg') continue;
              if (entry.msg !== exp.msg) continue;
            }
            if (exp.contains) {
              var jsonStr = JSON.stringify(entry);
              if (jsonStr.indexOf(exp.contains) === -1) continue;
            }
            found = true;
            break;
          }
          if (!found) {
            unmatched.push('expect[' + e + ']: type=' + exp.type + (exp.api ? ', api=' + exp.api : '') + (exp.msg ? ', msg=' + exp.msg : '') + (exp.contains ? ', contains=' + exp.contains : ''));
          }
        }
        return { passed: unmatched.length === 0, unmatched: unmatched, totalEntries: logs.length };
      })();
    `;

    const result = await page.evaluate(assertScript);
    if (!result.passed) {
      throw new Error(
        `[assertLogs] ${label} assertion failed:\n  Unmatched expectations:\n    ${result.unmatched.join(
          '\n    '
        )}\n  Total log entries: ${result.totalEntries}`
      );
    }
    console.log(
      `[assertLogs] ${label} all ${expect.length} expectations matched (total log entries: ${result.totalEntries})`
    );
  }
};
