import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { test } from "node:test";
import ts from "typescript";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";

function load(path, modules = {}) {
   const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
   const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } });
   const exports = {};
   vm.runInNewContext(outputText, { exports, URL, Error, atob, require: (name) => {
      if (!(name in modules)) throw new Error(`Unexpected import: ${name}`);
      return modules[name];
   } });
   return exports;
}
const metrics = load("lib/marketingMetrics.ts");
const chartExport = load("lib/chartExport.ts");
const logos = load("lib/marketingLogo.ts");
const insights = load("lib/marketingInsights.ts", { "./marketingMetrics": metrics });
const LineInteraction = load("components/marketing/LineChartInteraction.tsx", { react: React, "react/jsx-runtime": jsxRuntime, "./marketing.module.css": { default: {} } }).default;
const insightCharts = load("components/marketing/MarketingInsightChart.tsx", {
   react: React, "react/jsx-runtime": jsxRuntime, "@/lib/marketingMetrics": metrics, "./LineChartInteraction": { default: LineInteraction }, "@/lib/chartExport": chartExport, "./marketing.module.css": { default: {} },
});
const calendar = load("lib/marketingCalendar.ts");
const sharedPickerModules = { react: React, "react-dom": { createPortal: (child) => child }, "react/jsx-runtime": jsxRuntime, "@/lib/marketingMetrics": metrics, "./CalendarInput.module.css": { default: {} } };
const SharedPicker = load("components/ui/CalendarInput.tsx", sharedPickerModules).default;
const pickerModules = { "@/components/ui/CalendarInput": { default: SharedPicker },
   react: React, "react/jsx-runtime": jsxRuntime, "@/lib/marketingMetrics": metrics, "@/lib/marketingCalendar": calendar,
   "@/lib/getSupabaseAccessToken": { getSupabaseAccessToken: async () => "test-token" }, "./marketing.module.css": { default: {} },
};
const DatePicker = load("components/marketing/MarketingDatePicker.tsx", pickerModules).default;
const marketingChartModules = {
   react: React, "react/jsx-runtime": jsxRuntime, "@/lib/marketingMetrics": metrics,
   "./LineChartInteraction": { default: LineInteraction }, "@/lib/chartExport": chartExport, "./marketing.module.css": { default: {} },
};
const AudienceChart = load("components/marketing/MarketingChart.tsx", marketingChartModules).default;
const WeeklyChart = load("components/marketing/WeeklyGainsChart.tsx", { react: React, "react/jsx-runtime": jsxRuntime, "./MarketingInsightChart": insightCharts });
const RankChart = load("components/marketing/RankingChart.tsx", { react: React, "react/jsx-runtime": jsxRuntime, "./MarketingInsightChart": insightCharts });
const MixChart = load("components/marketing/PlatformMixChart.tsx", { react: React, "react/jsx-runtime": jsxRuntime, "./MarketingInsightChart": insightCharts });
const GrowthBars = load("components/marketing/GrowthChart.tsx", { react: React, "react/jsx-runtime": jsxRuntime, "./MarketingInsightChart": insightCharts });
const Heatmap = load("components/marketing/PlatformHeatmapChart.tsx", { react: React, "react/jsx-runtime": jsxRuntime, "./MarketingInsightChart": insightCharts });
const chartsModules = (react = React) => ({
   react, "react/jsx-runtime": jsxRuntime, "@/lib/marketingInsights": insights, "@/lib/marketingMetrics": metrics,
   "@/lib/getSupabaseAccessToken": { getSupabaseAccessToken: async () => "test-token" },
   "./GrowthChart": GrowthBars, "./MarketingChart": { default: AudienceChart }, "./MarketingDatePicker": { default: DatePicker }, "./MarketingInsightChart": insightCharts,
   "./PlatformHeatmapChart": Heatmap, "./PlatformMixChart": MixChart, "./RankingChart": RankChart, "./WeeklyGainsChart": WeeklyChart, "./marketing.module.css": { default: {} },
});
const Charts = load("components/marketing/MarketingCharts.tsx", chartsModules()).default;
/** The Charts tab with its state set directly, in order: period choice, platform, closed mode, focus, competitor, loaded range, retry. */
function chartsWithState(state) {
   let index = 0;
   const Component = load("components/marketing/MarketingCharts.tsx", chartsModules({ ...React, useCallback: (fn) => fn, useEffect: () => {}, useMemo: (fn) => fn(), useState: (initial) => {
      const position = index++;
      return [state[position] === undefined ? initial : state[position], (value) => { state[position] = value; }];
   } })).default;
   return (props) => { index = 0; return Component(props); };
}
function findAll(type, node) {
   if (!React.isValidElement(node)) return [];
   return [...(node.type === type ? [node] : []), ...React.Children.toArray(node.props.children).flatMap((child) => findAll(type, child))];
}
const logo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const { monthDays, parseSubscribers, validateChanges, platformSeries, growthBetween } = metrics;
const centre_id = "00000000-0000-0000-0000-000000000001";
const platform_id = "00000000-0000-0000-0000-000000000002";
const change = (subscribers, entry_date = "2026-09-14") => ({ centre_id, platform_id, entry_date, subscribers });

test("monthly sheets use calendar dates including leap years and year boundaries", () => {
   assert.equal(monthDays("2024-02").length, 29);
   assert.equal(monthDays("2100-02").length, 28);
   assert.equal(monthDays("2026-09").at(-1), "2026-09-30");
   assert.equal(monthDays("2026-12").at(-1), "2026-12-31");
   for (const month of ["2026-13", "2026-00", "2026-2", "bad", "0000-01"]) assert.throws(() => monthDays(month));
});

test("insight ranges cross months, leap days, and years without shifting calendar dates", () => {
   assert.deepEqual([...metrics.dateRangeDays("2024-02-28", "2024-03-02")], ["2024-02-28", "2024-02-29", "2024-03-01", "2024-03-02"]);
   assert.deepEqual([...metrics.dateRangeDays("2026-12-31", "2027-01-02")], ["2026-12-31", "2027-01-01", "2027-01-02"]);
   for (const [start, end] of [["2026-02-30", "2026-03-02"], ["2026-10-04", "2026-09-01"], ["", "2026-10-04"]]) assert.throws(() => metrics.dateRangeDays(start, end));
   const growth = insights.comparisonGrowth([{ id: centre_id }], [change(100, "2026-08-01"), change(150, "2026-10-04")], platform_id, "2026-08-01", "2026-10-04");
   assert.equal(growth[0].percent, 50);
   // No count by the start: growth begins at the first count after it, and says so.
   const late = insights.comparisonGrowth([{ id: centre_id }], [change(100, "2026-08-02"), change(150, "2026-10-04")], platform_id, "2026-08-01", "2026-10-04")[0];
   assert.equal(late.change, 50);
   assert.equal(late.from, "2026-08-02");
});

test("calendar coverage respects selected centres and platform and includes explicit zero", () => {
   const counts = calendar.calendarCoverage([change(0), change(100), { ...change(200), centre_id: "second" }, change(120, "2026-09-15"), { ...change(400, "2026-09-15"), platform_id: "other" }, { ...change(500, "2026-09-15"), centre_id: "excluded" }], [centre_id, "second"], platform_id);
   assert.equal(counts.get("2026-09-14").count, 2);
   assert.equal(counts.get("2026-09-14").complete, true);
   assert.equal(counts.get("2026-09-15").count, 1);
   assert.equal(counts.get("2026-09-15").complete, false);
   assert.equal(counts.has("2026-09-16"), false);
});

test("line chart hover shows all centres at the nearest date, preserves zero and missing values, and supports keyboard and touch", () => {
   let activeDate = null;
   const Interactive = load("components/marketing/LineChartInteraction.tsx", {
      react: { ...React, useId: () => "hover-test", useState: () => [activeDate, (next) => { activeDate = next; }] },
      "react/jsx-runtime": jsxRuntime, "./marketing.module.css": { default: {} },
   }).default;
   const days = ["2026-09-30", "2026-10-01", "2026-10-02"];
   const props = { days, left: 190, height: 620, label: "Growth momentum", unit: "Seven-day net subscribers", signed: true,
      series: [
         { id: "a", name: "First Academy", color: "#10b981", points: days.map((date) => ({ date, value: 1250 })) },
         { id: "b", name: "Second Academy", color: "#f59e0b", points: days.map((date) => ({ date, value: 0 })) },
         { id: "c", name: "Third Academy", color: "#fb7185", points: days.map((date) => ({ date, value: null })) },
      ], children: React.createElement("svg", { width: 1100, height: 620 }, React.createElement("title", {}, "Chart")),
   };
   const render = () => Interactive(props);
   const pointer = (clientX, pointerType = "mouse") => ({ clientX, clientY: 150, pointerType, currentTarget: { querySelector: () => ({ getBoundingClientRect: () => ({ left: 100, top: 50, width: 550, height: 310 }) }) } });
   render().props.onPointerMove(pointer(615));
   assert.equal(activeDate, "2026-10-02");
   const html = renderToStaticMarkup(render());
   assert.match(html, /role="tooltip"/);
   assert.match(html, /Oct 2, 2026/);
   assert.match(html, /First Academy<\/span><b>\+1,250<\/b>/);
   assert.match(html, /Second Academy<\/span><b>0<\/b>/);
   assert.match(html, /Third Academy<\/span><b>No data<\/b>/);
   assert.doesNotMatch(html, /translateX|position:absolute/);
   render().props.onPointerMove(pointer(640)); // Cross the plot's right edge towards the panel.
   assert.equal(activeDate, "2026-10-02");
   render().props.onPointerLeave({ pointerType: "touch" });
   assert.equal(activeDate, "2026-10-02");
   render().props.onKeyDown({ key: "ArrowLeft", preventDefault: () => {} });
   assert.equal(activeDate, "2026-10-01");
   render().props.onKeyDown({ key: "Home", preventDefault: () => {} });
   assert.equal(activeDate, "2026-09-30");
   render().props.onKeyDown({ key: "Escape", preventDefault: () => {} });
   assert.equal(activeDate, null);
   render().props.onPointerDown(pointer(195, "touch"));
   assert.equal(activeDate, "2026-09-30");
   render().props.onPointerLeave({ pointerType: "mouse" });
   assert.equal(activeDate, null);
   assert.doesNotMatch(renderToStaticMarkup(render()), /role="tooltip"/);
   activeDate = "2026-10-02";
   const percent = renderToStaticMarkup(Interactive({ ...props, percent: true, signed: false }));
   assert.match(percent, /1,250%/);
   assert.doesNotMatch(percent, /\+1,250/);
});

test("hover rankings follow each date's values with zero above negative values and missing values last", () => {
   let activeDate = "2026-10-01";
   const Interactive = load("components/marketing/LineChartInteraction.tsx", {
      react: { ...React, useId: () => "sorted-hover", useState: () => [activeDate, () => {}] },
      "react/jsx-runtime": jsxRuntime, "./marketing.module.css": { default: {} },
   }).default;
   const days = ["2026-10-01", "2026-10-02"];
   const series = [
      { id: "missing", name: "Missing", values: [null, null] },
      { id: "zero", name: "Zero", values: [0, 0] },
      { id: "a", name: "Academy A", values: [100, 300] },
      { id: "b", name: "Academy B", values: [200, 50] },
      { id: "negative", name: "Negative", values: [-5, -10] },
   ].map(({ values, ...centre }) => ({ ...centre, color: "#10b981", points: days.map((date, index) => ({ date, value: values[index] })) }));
   const renderOrder = () => {
      const html = renderToStaticMarkup(Interactive({ days, series, left: 190, height: 620, label: "Audience", unit: "Subscribers", children: React.createElement("svg") }));
      return [...html.matchAll(/<li[^>]*><i[^>]*><\/i><span>([^<]+)<\/span>/g)].map((match) => match[1]);
   };
   assert.deepEqual(renderOrder(), ["Academy B", "Academy A", "Zero", "Negative", "Missing"]);
   activeDate = days[1];
   assert.deepEqual(renderOrder(), ["Academy A", "Academy B", "Zero", "Negative", "Missing"]);
   assert.deepEqual(series.map((centre) => centre.id), ["missing", "zero", "a", "b", "negative"]);
});

test("audience trends bridge internal missing days and keep dots on recorded values only", () => {
   const props = { kind: "trend", centres: [{ id: centre_id, name: "Academy", color: "#10b981" }],
      entries: [change(0, "2026-09-02"), change(100, "2026-09-04")], platformId: platform_id,
      platformName: "Telegram", days: metrics.dateRangeDays("2026-09-01", "2026-09-05"), date: "2026-09-05", monthLabel: "September 2026", fitTrend: true };
   const html = renderToStaticMarkup(React.createElement(AudienceChart, { ...props, connectGaps: true }));
   const path = html.match(/<path d="([^"]+)"/)[1].trim();
   assert.match(path, /^M352.5,425\s+L677.5,165$/);
   assert.equal((html.match(/<circle[^>]*r="4"/g) || []).length, 2);
   assert.match(html, /Dots mark counts; a count stands until the next one/);
   const disconnected = renderToStaticMarkup(React.createElement(AudienceChart, props));
   assert.match(disconnected, /<path d="\s*M352.5,425\s+M677.5,165\s*"/);
   // Lines are named where they end, with their latest count.
   assert.match(html, /x="854"[^>]*>.*?Academy<tspan[^>]*> 100<\/tspan>/);
});

test("the chart period follows both pickers across years, loads that range, and keeps sheet edits", () => {
   const state = [{ month: "2026-09", preset: "custom", start: "2026-08-20", end: "2026-09-14" }, platform_id, undefined, undefined, undefined,
      { key: "2026-08-20|2026-09-14", entries: [change(50, "2026-08-20"), change(999, "2026-09-14")], error: "" }, 0];
   const render = chartsWithState(state);
   const props = { centres: [{ id: centre_id, name: "Academy", color: "#10b981" }], platforms: [{ id: platform_id, name: "Telegram", logo_data_url: logo }],
      days: monthDays("2026-09"), monthLabel: "September 2026", entries: [change(125)], excluded: new Set(), onToggle: () => {} };
   const trend = (tree) => findAll(AudienceChart, tree).find((chart) => chart.props.kind === "trend");
   let tree = render(props);
   let chart = trend(tree);
   assert.equal(chart.props.days[0], "2026-08-20");
   assert.equal(chart.props.days.at(-1), "2026-09-14");
   let html = renderToStaticMarkup(chart);
   assert.match(html, /Audience over time/);
   assert.match(html, /Telegram · Aug 20 – Sep 14, 2026/);
   assert.match(html, /Academy · 2026-08-20: 50/);
   assert.match(html, /Academy · 2026-09-14: 125/);
   assert.doesNotMatch(html, /999|STATISTICS/);
   assert.ok(html.includes(`<image href="${logo}"`));
   findAll(DatePicker, tree)[0].props.onChange("2025-12-31");
   tree = render(props);
   assert.equal(state[0].start, "2025-12-31");
   assert.equal(findAll(AudienceChart, tree).length, 0); // Wait for the new range's data.
   assert.match(renderToStaticMarkup(tree), /Loading this period/);
   findAll(DatePicker, tree)[1].props.onChange("2026-01-02");
   state[5] = { key: "2025-12-31|2026-01-02", entries: [change(10, "2025-12-31"), change(20, "2026-01-02")], error: "" };
   chart = trend(render(props));
   assert.deepEqual([...chart.props.days], ["2025-12-31", "2026-01-01", "2026-01-02"]);
   html = renderToStaticMarkup(chart);
   assert.match(html, />Dec 31, 2025<\/text>/);
   assert.match(html, />Jan 1, 2026<\/text>/); // The year shows where it changes.
   assert.match(html, />Jan 2<\/text>/);
   assert.doesNotMatch(html, /NaN|Infinity/);
   state[0] = { month: "2026-09", preset: "custom", start: "2026-09-14", end: "2026-09-14" };
   chart = trend(render(props));
   assert.deepEqual([...chart.props.days], ["2026-09-14"]);
   assert.doesNotMatch(renderToStaticMarkup(chart), /NaN|Infinity/);
});

test("custom calendar distinguishes complete, partial, empty, and unknown dates and disables invalid endpoints", () => {
   const OpenPicker = load("components/ui/CalendarInput.tsx", {
      ...sharedPickerModules, react: { ...React, useEffect: () => {}, useMemo: (fn) => fn(), useState: (initial) => [initial === false ? true : initial, () => {}] },
   }).default;
   const props = { label: "Comparison start", value: "2026-09-14", min: "1900-01-01", max: "2026-09-21", start: "2026-09-14", end: "2026-09-21", entries: [change(0), { ...change(200), centre_id: "second" }, change(120, "2026-09-15")], loadedMonth: "2026-09", centreIds: [centre_id, "second"], platformId: platform_id, platformName: "Telegram", onChange: () => {} };
   const generic = { label: props.label, value: props.value, min: props.min, max: props.max, start: props.start, end: props.end, onChange: props.onChange, recording: { context: "Telegram ? 2 selected centres", known: true, coverage: calendar.calendarCoverage(props.entries, props.centreIds, platform_id), total: 2, noun: "centres", allLabel: "All centres", someLabel: "Some centres" } };
   const html = renderToStaticMarkup(React.createElement(OpenPicker, generic));
   assert.match(html, /Sep 14, 2026: 2 of 2 centres recorded; complete data/);
   assert.match(html, /Sep 15, 2026: 1 of 2 centres recorded; partial data/);
   assert.match(html, /Sep 16, 2026: No recorded data/);
   assert.match(html, /data-date="2026-09-22"[^>]*disabled=""/);
   assert.match(html, /data-coverage="complete"/);
   assert.match(html, /data-coverage="partial"/);
   const unknown = renderToStaticMarkup(React.createElement(OpenPicker, { ...generic, recording: { ...generic.recording, known: false } }));
   assert.match(unknown, /Sep 14, 2026: Checking data/);
   assert.doesNotMatch(unknown, /Sep 14, 2026: No recorded data/);
   assert.match(unknown, /Checking this month/);
});

test("shared calendar preserves month bounds, required form values, optional clearing, and timestamp times", () => {
   function setup(props) {
      const emitted = [];
      const field = { value: props.value || "" };
      let stateIndex = 0;
      let refIndex = 0;
      const refs = [null, null, { focus: () => {} }, field];
      const Picker = load("components/ui/CalendarInput.tsx", { ...sharedPickerModules,
         react: { ...React, useId: () => "calendar-test", useEffect: () => {}, useCallback: (fn) => fn,
            useState: (initial) => [stateIndex++ === 0 ? true : initial, () => {}], useRef: () => ({ current: refs[refIndex++] }) },
      }).default;
      const tree = Picker({ ...props, onChange: (event) => emitted.push(event.target.value) });
      function find(predicate, node = tree) {
         if (!React.isValidElement(node)) return [];
         return [...(predicate(node) ? [node] : []), ...React.Children.toArray(node.props.children).flatMap((child) => find(predicate, child))];
      }
      return { tree, find, emitted };
   }
   const monthly = setup({ type: "month", value: "2026-09", min: "2026-03", max: "2026-10", name: "reportingMonth", required: true });
   assert.equal(monthly.find((node) => node.props["data-month"] === "2026-01")[0].props.disabled, true);
   monthly.find((node) => node.props["data-month"] === "2026-03")[0].props.onClick();
   assert.deepEqual(monthly.emitted, ["2026-03"]);
   const formField = monthly.find((node) => node.type === "input")[0];
   assert.equal(formField.props.name, "reportingMonth");
   assert.equal(formField.props.required, true);
   assert.equal(monthly.find((node) => node.type === "button" && node.props.children === "Clear").length, 0);
   const optional = setup({ type: "date", value: "2026-10-04", min: "2026-10-01", max: "2026-10-31" });
   optional.find((node) => node.type === "button" && node.props.children === "Clear")[0].props.onClick();
   assert.deepEqual(optional.emitted, [""]);
   const timestamp = setup({ type: "datetime-local", value: "2026-10-04T16:30" });
   timestamp.find((node) => node.props["data-date"] === "2026-10-05")[0].props.onClick();
   assert.deepEqual(timestamp.emitted, ["2026-10-05T16:30"]);
   timestamp.find((node) => node.type === "input" && node.props.type === "time")[0].props.onChange({ target: { value: "17:45" } });
   assert.equal(timestamp.emitted[1], "2026-10-04T17:45");
   assert.equal(setup({ type: "date", value: "", disabled: true }).find((node) => node.props.role === "dialog").length, 0);
});

test("subscriber input distinguishes missing data, zero, and grouped counts", () => {
   assert.equal(parseSubscribers("  "), null);
   assert.equal(parseSubscribers("0"), 0);
   assert.equal(parseSubscribers("183,873"), 183873);
   assert.equal(parseSubscribers("1 234 567"), 1234567);
   for (const value of ["-1", "1.5", "1e3", "12,34", "NaN", "Infinity", "1000000000000", "12 34"]) assert.throws(() => parseSubscribers(value));
});

test("save validation rejects invalid dates, IDs, coercion, duplicates, and oversized batches", () => {
   assert.equal(validateChanges([change(0), change(null, "2026-09-15")]).length, 2);
   for (const value of [[change(1, "2026-02-30")], [change("10")], [change(-1)], [change(1.5)], [change(undefined)], [{ ...change(1), centre_id: "bad" }], [change(1), change(2)], [], Array(5001).fill(change(1))]) assert.throws(() => validateChanges(value));
});

test("chart series isolate platforms and preserve unrecorded days as gaps", () => {
   const days = monthDays("2026-09");
   const series = platformSeries([{ id: centre_id, name: "Centre", color: "#10b981" }], [change(0), change(100, "2026-09-16"), { ...change(999), platform_id: "other" }], platform_id, days);
   assert.equal(series[0].points[13].value, 0);
   assert.equal(series[0].points[14].value, null);
   assert.equal(series[0].points[15].value, 100);
   assert.equal(series[0].points[0].value, null);
});

test("growth requires two observations and reports actual observed date ranges", () => {
   const point = (date, value) => ({ date, value });
   assert.equal(growthBetween([point("2026-09-01", 100), point("2026-09-02", null)]), null);
   const decline = growthBetween([point("2026-09-01", null), point("2026-09-14", 100), point("2026-09-15", null), point("2026-09-16", 75)]);
   assert.equal(decline.change, -25);
   assert.equal(decline.percent, -25);
   assert.equal(decline.start, "2026-09-14");
   assert.equal(decline.end, "2026-09-16");
   assert.equal(growthBetween([point("a", 0), point("b", 50)]).percent, null);
});

test("daily changes use the previous calendar day, including leap and year boundaries", () => {
   assert.equal(metrics.previousDate("2024-03-01"), "2024-02-29");
   assert.equal(metrics.previousDate("2026-01-01"), "2025-12-31");
   assert.equal(metrics.previousDate("2100-03-01"), "2100-02-28");
   const centres = [{ id: centre_id, name: "Centre", color: "#10b981" }];
   const delta = (entries) => metrics.dailyChanges(centres, entries, platform_id, "2026-09-01")[0].value;
   assert.equal(delta([change(0, "2026-08-31"), change(10, "2026-09-01")]), 10);
   assert.equal(delta([change(10, "2026-08-31"), change(0, "2026-09-01")]), -10);
   assert.equal(delta([change(0, "2026-08-31"), change(0, "2026-09-01")]), 0);
   assert.equal(delta([change(1.2, "2026-08-31"), change(1.3, "2026-09-01")]), 0.1);
   assert.equal(delta([change(10, "2026-08-30"), change(20, "2026-09-01")]), null);
   assert.equal(delta([change(10, "2026-08-31")]), null);
   assert.equal(delta([change(10, "2026-09-01"), { ...change(1, "2026-08-31"), platform_id: "other" }]), null);
});

test("daily change compares with each centre's previous count and names the day it compares with", () => {
   const Chart = load("components/marketing/MarketingChart.tsx", {
      react: React, "react/jsx-runtime": jsxRuntime,
      "@/lib/marketingMetrics": metrics, "./LineChartInteraction": { default: LineInteraction }, "@/lib/chartExport": chartExport, "./marketing.module.css": { default: {} },
   }).default;
   const centres = ["up", "down", "zero", "missing"].map((id) => ({ id, name: id, color: "#10b981" }));
   const entries = centres.flatMap((centre, index) => [
      { ...change(100, index === 3 ? "2026-08-30" : "2026-08-31"), centre_id: centre.id },
      { ...change([125, 90, 100, 150][index], "2026-09-01"), centre_id: centre.id },
   ]);
   const props = { kind: "change", centres, entries, platformId: platform_id, platformName: "Telegram", platformLogo: logo,
      days: monthDays("2026-09"), date: "2026-09-01", monthLabel: "September 2026" };
   const html = renderToStaticMarkup(React.createElement(Chart, props));
   assert.match(html, /Daily audience change/);
   assert.match(html, /Telegram · Sep 1, 2026 · since each centre&#x27;s previous count/);
   assert.match(html, />\+25<\/text>/);
   assert.match(html, />-10<\/text>/);
   assert.match(html, />0<\/text>/);
   // A centre that skipped a day compares with its last count, and the chart says which day that was.
   assert.match(html, />\+50<\/text>/);
   assert.match(html, /vs Sun Aug 30 · 2 days earlier/);
   const skipped = renderToStaticMarkup(React.createElement(Chart, { ...props, entries: entries.filter((entry) => entry.centre_id !== "up" || entry.entry_date !== "2026-09-01") }));
   assert.match(skipped, />Not counted<\/text>/);
   assert.match(skipped, /Not counted on Sep 1 · last counted Aug 31/);
   assert.ok(html.includes(`<image href="${logo}"`));
   assert.doesNotMatch(html, /NaN|Infinity/);
   const empty = renderToStaticMarkup(React.createElement(Chart, { ...props, entries: entries.filter((entry) => entry.entry_date === "2026-09-01") }));
   assert.doesNotMatch(empty, /<svg/);
   assert.match(empty, /Record a count on 2026-09-01 and an earlier one/);
});

test("daily total audience sums each platform's latest count and preserves missing versus zero", () => {
   const centres = ["complete", "partial", "zero", "missing"].map((id) => ({ id, name: id, color: "#10b981" }));
   const platforms = ["telegram", "instagram"].map((id) => ({ id, name: id }));
   const entry = (centre_id, platform_id, subscribers, entry_date = "2026-09-15") => ({ centre_id, platform_id, subscribers, entry_date });
   const totals = metrics.dailyAudienceTotals(centres, platforms, [
      entry("complete", "telegram", 100), entry("complete", "instagram", 200),
      entry("complete", "telegram", 999, "2026-09-14"), entry("complete", "unknown", 999),
      entry("partial", "telegram", 50), entry("zero", "telegram", 0), entry("zero", "instagram", 0),
   ], "2026-09-15");
   assert.equal(totals[0].value, 300);
   assert.equal(totals[0].recordedPlatforms, 2);
   assert.equal(totals[1].value, 50);
   assert.equal(totals[1].recordedPlatforms, 1);
   assert.equal(totals[1].totalPlatforms, 2);
   assert.equal(totals[2].value, 0);
   assert.equal(totals[3].value, null);
   assert.equal(totals[3].recordedPlatforms, 0);
});

test("total audience chart includes all-platform totals and coverage in its export SVG", () => {
   const Chart = load("components/marketing/MarketingChart.tsx", {
      react: React, "react/jsx-runtime": jsxRuntime,
      "@/lib/marketingMetrics": metrics, "./LineChartInteraction": { default: LineInteraction }, "@/lib/chartExport": chartExport, "./marketing.module.css": { default: {} },
   }).default;
   const html = renderToStaticMarkup(React.createElement(Chart, {
      kind: "total", centres: [{ id: centre_id, name: "IELTS ZONE", color: "#10b981" }],
      entries: [change(100), { ...change(200), platform_id: "another" }],
      platforms: [{ id: platform_id, name: "Telegram" }, { id: "another", name: "Instagram" }, { id: "third", name: "YouTube" }],
      platformId: platform_id, platformName: "Telegram", platformLogo: logo,
      days: monthDays("2026-09"), date: "2026-09-14", monthLabel: "September 2026",
   }));
   assert.match(html, /Total daily audience/);
   assert.match(html, /All platforms · Sep 14, 2026/);
   assert.match(html, /IELTS ZONE: 300/);
   assert.match(html, /YouTube not counted yet · Partial total/);
   assert.match(html, /audiences may overlap/);
   assert.doesNotMatch(html, /<image|NaN|Infinity/);
});

function routeHarness({ deny = false, dbError = null, allowLinkWrites = false, allowPlatformWrites = false } = {}) {
   const calls = [];
   const route = load("app/api/erp/marketing/route.ts", {
      "next/server": { NextResponse: { json: (body, options) => ({ body, status: options?.status || 200 }) } },
      "@/lib/erp": { erpJsonError: (error) => ({ message: error.message, status: error.message === "Forbidden." ? 403 : 400 }) },
      "@/lib/marketingMetrics": metrics, "./LineChartInteraction": { default: LineInteraction }, "@/lib/chartExport": chartExport,
      "@/lib/marketingLogo": logos,
      "@/lib/erpAuth": {
         requireErpPermission: async (_req, module, action) => { calls.push({ module, action }); if (deny) throw new Error("Forbidden."); return { user: { id: "actor" }, staff: { role: "admin" } }; },
         getErpPermissions: async () => ({ marketing: ["view", "manage"] }),
      },
      "@/lib/supabaseAdmin": { supabaseAdmin: {
         rpc: async (name, payload) => { calls.push({ name, payload }); return { error: dbError }; },
         from: (table) => {
            if (table === "marketing_closures") {
               const query = { select: () => query, order: () => query, then: (resolve) => resolve({ data: [], error: null }) };
               return query;
            }
            if (allowPlatformWrites) {
               const write = (payload) => {
                  calls.push({ table, payload });
                  const query = { eq: () => query, select: () => ({ single: async () => ({ data: payload, error: dbError }) }) };
                  return query;
               };
               return { insert: write, update: write };
            }
            if (!allowLinkWrites) throw new Error("Unexpected database access");
            return { upsert: (payload, options) => {
               calls.push({ table, payload, options });
               return { select: () => ({ single: async () => ({ data: payload, error: dbError }) }) };
            } };
         },
      } },
   });
   return { route, calls };
}

test("marketing writes require manage permission before accessing data", async () => {
   const { route, calls } = routeHarness({ deny: true });
   const result = await route.POST({ json: async () => ({ action: "saveEntries", changes: [change(100)] }) });
   assert.equal(result.status, 403);
   assert.equal(calls.length, 1);
   assert.equal(calls[0].module, "marketing");
   assert.equal(calls[0].action, "manage");
});

test("saving corrections and cleared cells uses one atomic RPC with the authenticated actor", async () => {
   const { route, calls } = routeHarness();
   const result = await route.POST({ json: async () => ({ action: "saveEntries", actor: "spoofed", changes: [change(100), change(null, "2026-09-15")] }) });
   assert.equal(result.status, 200);
   assert.equal(calls[1].name, "save_marketing_entries");
   assert.equal(calls[1].payload.actor, "actor");
   assert.equal(calls[1].payload.changes[1].subscribers, null);
});

test("invalid batches never reach the database and failed saves are not reported as success", async () => {
   const invalid = routeHarness();
   assert.equal((await invalid.route.POST({ json: async () => ({ action: "saveEntries", changes: [change(-1)] }) })).status, 400);
   assert.equal(invalid.calls.length, 1);
   const failed = routeHarness({ dbError: { code: "PGRST202" } });
   const result = await failed.route.POST({ json: async () => ({ action: "saveEntries", changes: [change(100)] }) });
   assert.equal(result.status, 400);
   assert.match(result.body.error, /marketing_metrics_schema.sql/);
});

test("marketing reads also enforce view permission", async () => {
   const { route, calls } = routeHarness({ deny: true });
   assert.equal((await route.GET({ url: "https://app.test/api/erp/marketing?month=2026-09" })).status, 403);
   assert.equal(calls[0].action, "view");
});

test("profile links accept common pasted domains and reject executable schemes and credentials", () => {
   assert.equal(metrics.parseProfileLink(" t.me/ieltszone "), "https://t.me/ieltszone");
   assert.equal(metrics.parseProfileLink("https://www.instagram.com/ieltszone/?hl=en"), "https://www.instagram.com/ieltszone/?hl=en");
   for (const url of ["javascript:alert(1)", "data:text/html,test", "file:///tmp/a", "ftp://example.com", "https://user:password@example.com", "not a link", "", null, "https://", "https://example.com/" + "a".repeat(2048)]) assert.throws(() => metrics.parseProfileLink(url));
});

test("profile URL saves are scoped to centre and platform and require manage access", async () => {
   const body = { action: "profileLink", centre_id, platform_id, url: "t.me/ieltszone" };
   const denied = routeHarness({ deny: true });
   assert.equal((await denied.route.POST({ json: async () => body })).status, 403);
   assert.equal(denied.calls.length, 1);
   const allowed = routeHarness({ allowLinkWrites: true });
   const result = await allowed.route.POST({ json: async () => body });
   assert.equal(result.status, 200);
   assert.equal(allowed.calls[0].action, "manage");
   assert.equal(allowed.calls[1].table, "marketing_profile_links");
   assert.equal(allowed.calls[1].options.onConflict, "centre_id,platform_id");
   assert.equal(result.body.profileLink.centre_id, centre_id);
   assert.equal(result.body.profileLink.platform_id, platform_id);
   assert.equal(result.body.profileLink.url, "https://t.me/ieltszone");
});

test("invalid profile URLs never reach the database", async () => {
   const { route, calls } = routeHarness();
   assert.equal((await route.POST({ json: async () => ({ action: "profileLink", centre_id, platform_id, url: "javascript:alert(1)" }) })).status, 400);
   assert.equal(calls.length, 1);
});

test("platform names open saved URLs in a new tab and only managers can add or edit links", () => {
   const Component = load("components/marketing/PlatformProfileLink.tsx", {
      react: React, "react/jsx-runtime": jsxRuntime,
      "@/lib/marketingMetrics": metrics, "./LineChartInteraction": { default: LineInteraction }, "@/lib/chartExport": chartExport, "./marketing.module.css": { default: {} },
   }).default;
   const props = { centreName: "IELTS ZONE", platformName: "Telegram", onSave: async () => {} };
   const render = (extra) => renderToStaticMarkup(React.createElement(Component, { ...props, ...extra }));
   const saved = render({ url: "https://t.me/ieltszone", canManage: true });
   assert.match(saved, /href="https:\/\/t.me\/ieltszone" target="_blank" rel="noopener noreferrer"/);
   assert.match(saved, /Edit IELTS ZONE&#x27;s Telegram link/);
   const unsaved = render({ canManage: true });
   assert.match(unsaved, /Add IELTS ZONE&#x27;s Telegram link/);
   assert.doesNotMatch(unsaved, /target="_blank"/);
   const readOnly = render({ url: "https://t.me/ieltszone", canManage: false });
   assert.match(readOnly, /target="_blank"/);
   assert.doesNotMatch(readOnly, /<button|<dialog/);
});

test("all export charts render valid standalone SVGs with accessible titles and no invalid coordinates", () => {
   const Chart = load("components/marketing/MarketingChart.tsx", {
      react: React, "react/jsx-runtime": jsxRuntime,
      "@/lib/marketingMetrics": metrics, "./LineChartInteraction": { default: LineInteraction }, "@/lib/chartExport": chartExport, "./marketing.module.css": { default: {} },
   }).default;
   const centres = [{ id: centre_id, name: "Centre & Academy", color: "#10b981" }];
   for (const kind of ["daily", "trend", "growth"]) {
      const html = renderToStaticMarkup(React.createElement(Chart, {
         kind, centres, entries: [change(100), change(75, "2026-09-16")],
         platformId: platform_id, platformName: "Instagram", days: monthDays("2026-09"),
         date: "2026-09-14", monthLabel: "September 2026", platformLogo: logo,
      }));
      assert.match(html, /xmlns="http:\/\/www.w3.org\/2000\/svg"/);
      assert.match(html, /<title>[^<]+Instagram[^<]*<\/title>/);
      assert.match(html, /Centre &amp; Academy/);
      assert.ok(html.includes(`<image href="${logo}"`));
      assert.match(html, /<text x="91" y="90"/);
      assert.doesNotMatch(html, /NaN|Infinity/);
      if (kind === "growth") assert.match(html, /-25/);
   }
});

test("platform logos accept bounded PNG data and reject external images, SVGs, and oversized dimensions", () => {
   assert.equal(logos.validatePlatformLogo(logo), logo);
   assert.equal(logos.validatePlatformLogo(null), null);
   for (const invalid of ["https://example.com/logo.png", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/png;base64,aGVsbG8=", "data:image/png;base64," + "A".repeat(350000), undefined]) assert.throws(() => logos.validatePlatformLogo(invalid));
   const oversized = Buffer.from(logo.slice(22), "base64");
   oversized.writeUInt32BE(257, 16);
   assert.throws(() => logos.validatePlatformLogo(`data:image/png;base64,${oversized.toString("base64")}`));
});

test("centre checkboxes exclude centres from every chart and export while allowing an empty selection", () => {
   const centres = [{ id: centre_id, name: "Visible centre", color: "#10b981" }, { id: "hidden", name: "Hidden centre", color: "#6366f1" }];
   const platform = { id: platform_id, name: "Telegram" };
   const props = { centres, platforms: [platform], days: monthDays("2026-09"), monthLabel: "September 2026", onToggle: () => {},
      entries: [change(100), change(120, "2026-09-15"), { ...change(99999), centre_id: "hidden" }, { ...change(199999, "2026-09-15"), centre_id: "hidden" }] };
   const html = renderToStaticMarkup(React.createElement(Charts, { ...props, excluded: new Set(["hidden"]) }));
   assert.equal((html.match(/type="checkbox"/g) || []).length, 2);
   const charts = [...html.matchAll(/<svg[^>]*role="img"[\s\S]*?<\/svg>/g)].map((match) => match[0]);
   // Latest, over time, ranking, growth, weekly, latest day, platform mix, heatmap and share; momentum needs a week and the gap needs two centres.
   assert.equal(charts.length, 9);
   for (const chart of charts) {
      assert.match(chart, /Visible centre/);
      assert.doesNotMatch(chart, /Hidden centre|99,999|199,999/);
   }
   assert.doesNotMatch(html, /Hidden centre · |99,999/);
   const empty = renderToStaticMarkup(React.createElement(Charts, { ...props, excluded: new Set(centres.map((centre) => centre.id)) }));
   assert.match(empty, /Select at least one learning centre/);
   assert.doesNotMatch(empty, /<svg|Export JPG/);
});

test("insight growth uses the latest counts on or before shared dates and leaves zero baselines undefined", () => {
   const centres = [{ id: centre_id }, { id: "missing" }, { id: "zero" }];
   const rows = insights.comparisonGrowth(centres, [change(100), change(125, "2026-09-21"),
      { ...change(50, "2026-09-15"), centre_id: "missing" }, { ...change(75, "2026-09-21"), centre_id: "missing" },
      { ...change(0), centre_id: "zero" }, { ...change(40, "2026-09-21"), centre_id: "zero" },
      { ...change(999), platform_id: "other" }], platform_id, "2026-09-14", "2026-09-21");
   assert.equal(rows[0].percent, 25);
   assert.equal(rows[0].change, 25);
   // Not counted on the start date: starts from its first count after it.
   assert.equal(rows[1].change, 25);
   assert.equal(rows[1].from, "2026-09-15");
   assert.equal(rows[2].change, 40);
   assert.equal(rows[2].percent, null);
   assert.equal(insights.comparisonGrowth(centres, [change(100)], platform_id, "2026-09-14", "2026-09-14")[0].change, null);
});

test("momentum compares with the latest count seven days earlier, supports losses, and crosses calendar boundaries", () => {
   assert.equal(metrics.previousDate("2024-03-01", 7), "2024-02-23");
   assert.equal(metrics.previousDate("2026-01-01", 7), "2025-12-25");
   const series = insights.momentumSeries([{ id: centre_id }], [change(100, "2026-08-31"), change(90, "2026-09-07"), change(130, "2026-09-08")], platform_id, ["2026-09-07", "2026-09-08"]);
   assert.equal(series[0].points[0].value, -10);
   // Sep 8 compares with Sep 1, whose latest count is Aug 31's.
   assert.equal(series[0].points[1].value, 30);
   assert.equal(series[0].points.map((point) => point.fresh).join(), "true,true");
   const zero = insights.momentumSeries([{ id: centre_id }], [change(0), change(0, "2026-09-21")], platform_id, ["2026-09-21"]);
   assert.equal(zero[0].points[0].value, 0);
});

test("marketing reads include the prior seven days and paginate all observations for momentum", async () => {
   const calls = [];
   const page = Array.from({ length: 1000 }, () => change(100, "2026-08-25"));
   const route = load("app/api/erp/marketing/route.ts", {
      "next/server": { NextResponse: { json: (body, options) => ({ body, status: options?.status || 200 }) } },
      "@/lib/erp": { erpJsonError: (error) => ({ message: error.message, status: 400 }) },
      "@/lib/marketingMetrics": metrics, "@/lib/marketingLogo": logos,
      "@/lib/erpAuth": { requireErpPermission: async () => ({ staff: { role: "admin" } }), getErpPermissions: async () => ({ marketing: ["view"] }) },
      "@/lib/supabaseAdmin": { supabaseAdmin: { from: (table) => {
         const query = { select: () => query, order: () => query,
            gte: (field, value) => { calls.push({ table, field, min: value }); return query; },
            lte: (field, value) => { calls.push({ table, field, max: value }); return query; },
            range: async (start) => ({ data: table === "marketing_entries" ? start === 0 ? page : [change(120)] : [], error: null }),
            then: (resolve) => resolve({ data: [], error: null }),
         };
         return query;
      } } },
   });
   const result = await route.GET({ url: "https://app.test/api/erp/marketing?month=2026-09" });
   assert.equal(result.status, 200);
   assert.equal(result.body.entries.length, 1001);
   assert.equal(result.body.canManage, false);
   assert.equal(calls.filter((call) => call.min === "2026-08-25").length, 2);
   assert.equal(calls.filter((call) => call.max === "2026-09-30").length, 2);
   calls.length = 0;
   const ranged = await route.GET({ url: "https://app.test/api/erp/marketing?start=2026-08-01&end=2026-10-04" });
   assert.equal(ranged.status, 200);
   assert.equal(ranged.body.entries.length, 1001);
   assert.equal(calls.filter((call) => call.min === "2026-07-25").length, 2);
   assert.equal(calls.filter((call) => call.max === "2026-10-04").length, 2);
   for (const query of ["start=2026-10-04&end=2026-08-01", "start=2026-02-30&end=2026-10-04", "start=2026-08-01"]) {
      calls.length = 0;
      assert.equal((await route.GET({ url: `https://app.test/api/erp/marketing?${query}` })).status, 400);
      assert.equal(calls.length, 0);
   }
});

test("axes use round ticks, short dates and line labels that never overlap", () => {
   assert.deepEqual({ ...metrics.niceTicks(10_496, 22_990), ticks: [...metrics.niceTicks(10_496, 22_990).ticks] }, { min: 10_000, max: 25_000, step: 5_000, decimals: 0, ticks: [10_000, 15_000, 20_000, 25_000] });
   assert.deepEqual([...metrics.niceTicks(15_604, 15_669).ticks], [15_600, 15_620, 15_640, 15_660, 15_680]);
   assert.deepEqual([...metrics.niceTicks(0.12, 0.31).ticks], [0.1, 0.15, 0.2, 0.25, 0.3, 0.35]);
   assert.equal(metrics.niceTicks(0.12, 0.31).decimals, 2);
   assert.deepEqual([...metrics.niceTicks(5, 5).ticks], [4, 4.5, 5, 5.5, 6]);
   assert.equal(metrics.dateRangeLabel("2026-12-01", "2026-12-07"), "Dec 1 – 7, 2026");
   assert.equal(metrics.dateRangeLabel("2026-10-01", "2026-12-07"), "Oct 1 – Dec 7, 2026");
   assert.equal(metrics.dateRangeLabel("2025-12-08", "2026-12-07"), "Dec 8, 2025 – Dec 7, 2026");
   assert.equal(metrics.dateRangeLabel("2026-12-07", "2026-12-07"), "Dec 7, 2026");
   assert.deepEqual([...metrics.dateTicks(metrics.dateRangeDays("2026-12-01", "2026-12-31")).map((tick) => tick.label)], ["Dec 1", "Dec 5", "Dec 9", "Dec 13", "Dec 17", "Dec 21", "Dec 25", "Dec 29", "Dec 31"]);
   assert.deepEqual([...metrics.spreadLabels([200, 205, 300, 420, 421], 16, 165, 425)], [200, 216, 300, 409, 425]);
});

test("multi-month insight charts use full date ticks and keep long ranges readable", () => {
   const days = metrics.dateRangeDays("2026-08-01", "2026-10-04");
   const html = renderToStaticMarkup(React.createElement(insightCharts.InsightLines, {
      title: "Trend", subtitle: "August to October", toolbar: "Test", footer: "Test", filename: "test.jpg", emptyMessage: "No data",
      days, series: metrics.platformSeries([{ id: centre_id, name: "Centre", color: "#10b981" }], [change(100, days[0]), change(150, days.at(-1))], platform_id, days), axisLabel: "Subscribers",
   }));
   assert.match(html, />Aug 1<\/text>/);
   assert.match(html, />Oct 4<\/text>/);
   assert.ok((html.match(/y="451"/g) || []).length <= 10);
   // Over 45 days only isolated counts keep their dots; each line is named at its end.
   assert.equal((html.match(/<circle[^>]*r="4"/g) || []).length, 2);
   assert.match(html, /Dots are hidden for periods over 45 days/);
   assert.match(html, />Centre<tspan[^>]*> \+150<\/tspan>/);
   const year = metrics.dateRangeDays("2025-11-01", "2026-10-31");
   const long = renderToStaticMarkup(React.createElement(insightCharts.InsightLines, {
      title: "Trend", subtitle: "A year", toolbar: "Test", footer: "Test", filename: "test.jpg", emptyMessage: "No data", axisLabel: "Subscribers",
      days: year, series: metrics.platformSeries([{ id: centre_id, name: "Centre", color: "#10b981" }], year.map((day, index) => change(10_000 + index * 37, day)), platform_id, year),
   }));
   // Month starts label a long axis, with the year where it changes; ticks are round numbers.
   assert.deepEqual([...long.matchAll(/y="451"[^>]*>([^<]+)</g)].map((match) => match[1]), ["Nov 2025", "Dec", "Jan 2026", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct"]);
   assert.deepEqual([...long.matchAll(/text-anchor="end"[^>]*>([^<]+)</g)].map((match) => match[1]), ["10,000", "15,000", "20,000", "25,000"]);
   assert.equal((long.match(/<circle[^>]*r="4"/g) || []).length, 0);
   assert.doesNotMatch(html, /NaN|Infinity/);
});

test("the custom period accepts other months and range data keeps sheet edits and cleared cells", () => {
   const state = [{ month: "2026-10", preset: "custom", start: "2026-08-01", end: "2026-10-04" }, platform_id, undefined, undefined, undefined,
      { key: "2026-08-01|2026-10-04", entries: [change(100, "2026-08-01"), change(125, "2026-10-04")], error: "" }, 0];
   const render = chartsWithState(state);
   const props = { centres: [{ id: centre_id, name: "Centre", color: "#10b981" }], platforms: [{ id: platform_id, name: "Telegram" }], days: monthDays("2026-10"),
      monthLabel: "October 2026", entries: [change(150, "2026-10-04")], excluded: new Set(), onToggle: () => {} };
   const tree = render(props);
   const pickers = findAll(DatePicker, tree);
   assert.equal(pickers[0].props.min, "1900-01-01");
   assert.equal(pickers[1].props.max, "2199-12-31");
   pickers[0].props.onChange("2026-07-01");
   assert.equal(state[0].start, "2026-07-01");
   state[0].start = "2026-08-01";
   // The sheet's 150 on Oct 4 wins over the stored 125.
   const html = renderToStaticMarkup(render(props));
   assert.match(html, /\+50%/);
   assert.match(html, /Aug 1 → Oct 4/);
   const cleared = renderToStaticMarkup(render({ ...props, entries: [] }));
   assert.match(cleared, /Record at least two counts for a centre in this period/);
   assert.doesNotMatch(cleared, /\+25%/);
   state[5] = { key: "old-range", entries: [], error: "" };
   const pending = renderToStaticMarkup(render(props));
   assert.match(pending, /Loading this period/);
   assert.doesNotMatch(pending, /role="img"/);
});

test("audience shares use each centre's latest count and never turn missing or all-zero totals into shares", () => {
   const centres = [{ id: centre_id }, { id: "second" }];
   const entries = [change(100), { ...change(300), centre_id: "second" }, change(200, "2026-09-15"),
      change(0, "2026-09-16"), { ...change(0, "2026-09-16"), centre_id: "second" }];
   const shares = insights.audienceShareSeries(centres, entries, platform_id, ["2026-09-14", "2026-09-15", "2026-09-16"]);
   assert.equal(shares[0].points[0].value, 25);
   assert.equal(shares[1].points[0].value, 75);
   // Sep 15: the second centre keeps its Sep 14 count.
   assert.equal(shares[0].points[1].value, 40);
   assert.equal(shares[1].points[1].value, 60);
   assert.equal(shares[1].points[1].fresh, false);
   for (const series of shares) assert.equal(series.points[2].value, null);
   const before = insights.audienceShareSeries(centres, [change(100, "2026-09-15"), { ...change(300, "2026-09-16"), centre_id: "second" }], platform_id, ["2026-09-15"]);
   assert.equal(before[0].points[0].value, null);
   assert.equal(insights.audienceShareSeries(centres.slice(0, 1), entries, platform_id, ["2026-09-15"])[0].points[0].value, 100);
});

test("competitor gap preserves direction, uses each centre's latest count, and excludes unselected centres", () => {
   const centres = [{ id: centre_id, name: "Focus" }, { id: "second", name: "Competitor" }];
   const entries = [change(100), { ...change(150), centre_id: "second" }, change(175, "2026-09-15")];
   const gap = insights.competitorGapSeries(centres, entries, platform_id, ["2026-09-14", "2026-09-15"], centre_id, "second");
   assert.equal(gap[0].points[0].value, -50);
   assert.equal(gap[0].points[1].value, 25);
   assert.equal(insights.competitorGapSeries(centres, entries, platform_id, ["2026-09-14"], "second", centre_id)[0].points[0].value, 50);
   assert.equal(insights.competitorGapSeries(centres.slice(0, 1), entries, platform_id, ["2026-09-14"], centre_id, "second").length, 0);
   assert.equal(insights.competitorGapSeries(centres, entries, platform_id, ["2026-09-14"], centre_id, centre_id).length, 0);
});

test("growth, momentum, heatmap, share and gap draw from one period with signed results and explicit missing cells", () => {
   const centres = [{ id: centre_id, name: "Focus & Academy", color: "#10b981" }, { id: "second", name: "Competitor", color: "#6366f1" }];
   const platform = { id: platform_id, name: "Instagram" };
   const entries = [change(100), change(125, "2026-09-21"), { ...change(200), centre_id: "second" }, { ...change(180, "2026-09-21"), centre_id: "second" }];
   const props = { centres, entries, platforms: [platform, { id: "empty", name: "Telegram" }], days: monthDays("2026-09"), monthLabel: "September 2026", excluded: new Set(), onToggle: () => {} };
   const html = renderToStaticMarkup(chartsWithState([undefined, platform_id])(props));
   for (const title of ["Growth in this period", "Growth momentum", "Centre × platform growth", "Share of tracked audience", "Gap to competitor"]) assert.ok(html.includes(title));
   assert.match(html, /Sep 14 → Sep 21/);
   assert.match(html, /\+25%/);
   assert.match(html, /-10%/);
   assert.match(html, /-100/);
   assert.match(html, /No data/);
   assert.match(html, /Focus &amp; Academy minus Competitor/);
   assert.doesNotMatch(html, /NaN|Infinity|STATISTICS/);
   const empty = renderToStaticMarkup(chartsWithState([undefined, platform_id])({ ...props, entries: [] }));
   assert.doesNotMatch(empty, /role="img"/);
   assert.equal((empty.match(/<button disabled="">/g) || []).length, 11);
   const zeros = renderToStaticMarkup(chartsWithState([undefined, platform_id])({ ...props, entries: entries.map((entry) => ({ ...entry, subscribers: 0 })) }));
   assert.match(zeros, /% unavailable \(starts at 0\)/);
   assert.doesNotMatch(zeros, /NaN|Infinity/);
});

test("platform create, replace, remove, and name-only edits preserve intended logo state", async () => {
   for (const body of [
      { action: "platform", name: "Telegram", logo_data_url: logo },
      { action: "platform", id: platform_id, name: "Telegram", logo_data_url: logo },
      { action: "platform", id: platform_id, name: "Telegram", logo_data_url: null },
      { action: "platform", id: platform_id, name: "Telegram renamed" },
   ]) {
      const { route, calls } = routeHarness({ allowPlatformWrites: true });
      const response = await route.POST({ json: async () => body });
      assert.equal(response.status, 200);
      assert.equal(calls[0].action, "manage");
      assert.equal(calls[1].table, "marketing_platforms");
      assert.equal(response.body.record.logo_data_url, body.logo_data_url);
      assert.equal(Object.hasOwn(response.body.record, "logo_data_url"), Object.hasOwn(body, "logo_data_url"));
   }
});

test("invalid or unauthorized logo changes do not reach the database", async () => {
   const invalid = routeHarness();
   const body = { action: "platform", name: "Telegram", logo_data_url: "data:image/svg+xml;base64,PHN2Zz4=" };
   assert.equal((await invalid.route.POST({ json: async () => body })).status, 400);
   assert.equal(invalid.calls.length, 1);
   const denied = routeHarness({ deny: true });
   assert.equal((await denied.route.POST({ json: async () => ({ ...body, logo_data_url: logo }) })).status, 403);
   assert.equal(denied.calls.length, 1);
});

const statCategoryA = { id: "00000000-0000-0000-0000-000000000001", name: "Active debt", color: "#10b981" };
const statCategoryB = { id: "00000000-0000-0000-0000-000000000002", name: "Finished debt", color: "#6366f1" };
const observation = (value, day, id = statCategoryA.id) => ({ centre_id: id, platform_id: "stats", entry_date: day, subscribers: value });

test("opt-in daily change lookback skips unrecorded days and names the compared date", () => {
   const centres = [statCategoryA, statCategoryB];
   const entries = [observation(100, "2026-11-07"), observation(130, "2026-11-09"), observation(50, "2026-10-31", statCategoryB.id), observation(60, "2026-11-09", statCategoryB.id)];
   const [a, b] = metrics.dailyChanges(centres, entries, "stats", "2026-11-09", 7);
   assert.equal(a.value, 30);
   assert.equal(a.since, "2026-11-07");
   assert.equal(b.value, null);
   assert.equal(metrics.dailyChanges(centres, entries, "stats", "2026-11-09")[0].value, null);
   const html = renderToStaticMarkup(React.createElement(AudienceChart, { kind: "change", centres, entries, platformId: "stats", platformName: "UZS",
      days: metrics.monthDays("2026-11"), date: "2026-11-09", monthLabel: "November 2026", lookback: { change: 7, baseline: 14 } }));
   assert.match(html, /\+30/);
   assert.match(html, /vs Sat Nov 7 · 2 days earlier/);
});

test("opt-in growth baseline starts from the last figure before the period", () => {
   const points = [{ date: "2026-10-30", value: 80 }, { date: "2026-10-31", value: null }, { date: "2026-11-01", value: null }, { date: "2026-11-03", value: 90 }, { date: "2026-11-12", value: 100 }];
   assert.equal(JSON.stringify(metrics.growthWithBaseline(points, "2026-11-01")), JSON.stringify({ change: 20, percent: 25, start: "2026-10-30", end: "2026-11-12" }));
   assert.equal(metrics.growthWithBaseline(points.slice(0, 3), "2026-11-01"), null);
   assert.equal(metrics.growthWithBaseline(points.slice(3), "2026-11-01").start, "2026-11-03");
});

test("opt-in dashed gaps bridge unrecorded days instead of breaking the line", () => {
   const entries = [observation(10, "2026-11-06"), observation(11, "2026-11-07"), observation(13, "2026-11-09")];
   const props = { kind: "trend", fitTrend: true, centres: [statCategoryA], entries, platformId: "stats", platformName: "UZS", days: metrics.monthDays("2026-11"), date: "2026-11-09", monthLabel: "November 2026" };
   const dashed = renderToStaticMarkup(React.createElement(AudienceChart, { ...props, dashGaps: true }));
   assert.equal((dashed.match(/stroke-dasharray="5 6"/g) || []).length, 1);
   const broken = renderToStaticMarkup(React.createElement(AudienceChart, props));
   assert.doesNotMatch(broken, /stroke-dasharray="5 6"/);
});

test("total audience adds every platform's latest count, carries skipped days, and stops after the latest counted day", () => {
   const other = "other-platform";
   const entries = [
      change(100, "2026-09-02"), { ...change(40, "2026-09-04"), platform_id: other }, change(110, "2026-09-05"),
      { ...change(999, "2026-09-05"), platform_id: "not-listed" }, { ...change(5, "2026-09-03"), centre_id: "second" },
   ];
   const series = insights.totalAudienceSeries([{ id: centre_id, name: "A", color: "#10b981" }, { id: "second", name: "B", color: "#6366f1" }, { id: "empty", name: "C", color: "#f59e0b" }],
      [platform_id, other], entries, metrics.dateRangeDays("2026-09-01", "2026-09-07"));
   assert.equal(series[0].points.map((point) => point.value ?? "").join(), ",100,100,140,150,,");
   assert.equal(series[0].points.map((point) => point.platforms).join(), "0,1,1,2,2,0,0");
   // An earlier count before the period still counts as the starting figure.
   const later = insights.totalAudienceSeries([{ id: centre_id, name: "A", color: "#10b981" }], [platform_id, other], entries, metrics.dateRangeDays("2026-09-03", "2026-09-05"));
   assert.equal(later[0].points.map((point) => point.value).join(), "100,140,150");
   // B keeps its count up to the latest day anyone was counted (Sep 5), then stops.
   assert.equal(series[1].points.map((point) => point.value ?? "").join(), ",,5,5,5,,");
   assert.equal(series[1].points.map((point) => point.fresh).join(), "false,false,true,false,false,false,false");
   assert.ok(series[2].points.every((point) => point.value === null));
});

test("the Charts tab defaults to this month and all platforms, with one control bar, a summary and four sections", () => {
   const centres = [{ id: centre_id, name: "Visible centre", color: "#10b981" }, { id: "second", name: "Second centre", color: "#6366f1" }];
   const other = "other-platform";
   const html = renderToStaticMarkup(React.createElement(Charts, {
      centres, platforms: [{ id: platform_id, name: "Telegram" }, { id: other, name: "Instagram" }], days: monthDays("2026-09"), monthLabel: "September 2026",
      excluded: new Set(), onToggle: () => {},
      entries: [change(100, "2026-09-02"), { ...change(40, "2026-09-04"), platform_id: other }, change(110, "2026-09-10"), { ...change(90, "2026-09-03"), centre_id: "second" }, { ...change(95, "2026-09-10"), centre_id: "second" }],
   }));
   assert.match(html, /role="group" aria-label="Chart settings"/);
   assert.match(html, /<option value="month" selected="">This month<\/option>/);
   assert.match(html, /Last 12 months/);
   assert.match(html, /<option value="" selected="">All platforms<\/option>/);
   for (const section of ["audience", "growth", "platforms", "competitors"]) {
      assert.match(html, new RegExp(`href="#marketing-${section}"`));
      assert.match(html, new RegExp(`id="marketing-${section}"`));
   }
   // Summary: Visible centre leads with Telegram 110 + Instagram 40 on Sep 10; Instagram's count is six days old; Second centre has no Instagram yet.
   assert.match(html, /Biggest audience · Sep 10<\/span><strong>150<\/strong><small>Visible centre · 55 ahead of Second centre/);
   assert.match(html, /Most new subscribers<\/span><strong>\+50<\/strong><small>Visible centre/);
   assert.match(html, /Counts older than 3 days<\/span><strong>2<em> \/ 4<\/em>/);
   assert.match(html, /Visible centre · Instagram \(Sep 4\), Second centre · Instagram \(never\)/);
   assert.match(html, /Total daily audience/);
   // Nobody was counted after Sep 10, so the charts end there instead of running on to Sep 30.
   assert.match(html, /aria-label="Audience over time, All platforms · Sep 1 – 10, 2026"/);
   assert.match(html, /aria-label="Growth momentum, All platforms · Sep 1 – 10, 2026"/);
   assert.doesNotMatch(html, /NaN|Infinity|Loading this period|Sep 30/);
});

// ── Closed channels ─────────────────────────────────────────────────────────────
const youtube = "00000000-0000-0000-0000-000000000003";
const closure = (closed_on, reopened_on = null, extra = {}) => ({ id: `closure-${closed_on}`, centre_id, platform_id, closed_on, reopened_on, reason: "banned", note: "", ...extra });

test("closures cover their days, split channels, and reject overlaps and bad input", () => {
   const closures = [closure("2026-09-10", "2026-09-20")];
   assert.equal(metrics.closureOn(closures, centre_id, platform_id, "2026-09-09"), undefined);
   assert.ok(metrics.closureOn(closures, centre_id, platform_id, "2026-09-10"));
   assert.ok(metrics.closureOn(closures, centre_id, platform_id, "2026-09-19"));
   assert.equal(metrics.closureOn(closures, centre_id, platform_id, "2026-09-20"), undefined);
   assert.equal(metrics.closureOn(closures, centre_id, youtube, "2026-09-12"), undefined);
   assert.equal(["2026-09-09", "2026-09-10", "2026-09-20"].map((date) => metrics.channelIndex(closures, centre_id, platform_id, date)).join(), "0,1,2");
   assert.ok(metrics.overlappingClosure(closures, { centre_id, platform_id, closed_on: "2026-09-19", reopened_on: null }));
   assert.equal(metrics.overlappingClosure(closures, { centre_id, platform_id, closed_on: "2026-09-20", reopened_on: null }), undefined);
   assert.ok(metrics.overlappingClosure([closure("2026-09-25")], { centre_id, platform_id, closed_on: "2026-09-01", reopened_on: "2026-09-26" }));
   assert.equal(metrics.overlappingClosure(closures, { ...closures[0], reopened_on: "2026-09-25" }), undefined); // Editing itself.
   const valid = metrics.validateClosure({ centre_id, platform_id, closed_on: "2026-09-10", reason: "deleted", note: "  gone  " });
   assert.equal(valid.reopened_on, null);
   assert.equal(valid.note, "gone");
   for (const body of [{ closed_on: "2026-02-30" }, { closed_on: "2026-13-01" }, { reopened_on: "2026-09-10" }, { reopened_on: "2026-09-01" }, { reason: "hacked" }, { note: "x".repeat(201) }, { centre_id: "nope" }, { id: "bad" }]) {
      assert.throws(() => metrics.validateClosure({ centre_id, platform_id, closed_on: "2026-09-10", reason: "banned", ...body }));
   }
});

test("closed channels drop out of totals, don't make them partial, and a new channel starts fresh", () => {
   const platforms = [{ id: platform_id, name: "Telegram" }, { id: youtube, name: "YouTube" }];
   const closures = [{ ...closure("2026-09-05", "2026-09-08"), platform_id: youtube }];
   const entries = [change(100, "2026-09-01"), { ...change(50, "2026-09-02"), platform_id: youtube }, change(110, "2026-09-06"), { ...change(4, "2026-09-09"), platform_id: youtube }];
   const totals = metrics.dailyAudienceTotals([{ id: centre_id, name: "A", color: "#10b981" }], platforms, entries, "2026-09-06", closures)[0];
   assert.equal(totals.value, 110);
   assert.equal(totals.totalPlatforms, 1);
   assert.equal(totals.closedPlatforms, 1);
   const days = metrics.dateRangeDays("2026-09-01", "2026-09-09");
   const centres = [{ id: centre_id, name: "A", color: "#10b981" }];
   const series = insights.totalAudienceSeries(centres, [platform_id, youtube], entries, days, closures);
   // 150 until YouTube closes, Telegram alone while closed and before the new channel's first count, then 110 + 4.
   assert.equal(series[0].points.map((point) => point.value).join(), "100,150,150,150,100,110,110,110,114");
   // Like for like leaves out YouTube, which wasn't open the whole period.
   const like = insights.totalAudienceSeries(centres, [platform_id, youtube], entries, days, closures, true);
   assert.equal(like[0].points.map((point) => point.value ?? "").join(), "100,100,100,100,100,110,110,110,110");
   // A period inside the new channel's life keeps it.
   const later = insights.totalAudienceSeries(centres, [platform_id, youtube], entries, ["2026-09-09"], closures, true);
   assert.equal(later[0].points[0].value, 114);
});

test("changes, growth and comparisons never cross a closure", () => {
   const centres = [{ id: centre_id, name: "A", color: "#10b981" }];
   const closures = [closure("2026-09-05", "2026-09-08")];
   const entries = [change(5000, "2026-09-03"), change(5100, "2026-09-04"), change(10, "2026-09-08"), change(25, "2026-09-10")];
   assert.equal(metrics.dailyChanges(centres, entries, platform_id, "2026-09-08", 7, closures)[0].value, null);
   assert.equal(metrics.dailyChanges(centres, entries, platform_id, "2026-09-08", 7)[0].value, -5090);
   assert.equal(metrics.dailyChanges(centres, entries, platform_id, "2026-09-10", 7, closures)[0].value, 15);
   const points = metrics.withChannels(metrics.platformSeries(centres, entries, platform_id, monthDays("2026-09")), closures, platform_id)[0].points;
   assert.equal(metrics.growthBetween(metrics.currentChannel(points)).change, 15);
   // Across a closure, growth only covers the new channel, from its first count.
   const across = insights.comparisonGrowth(centres, entries, platform_id, "2026-09-03", "2026-09-10", closures)[0];
   assert.equal(across.change, 15);
   assert.equal(across.from, "2026-09-08");
   assert.equal(insights.comparisonGrowth(centres, entries, platform_id, "2026-09-08", "2026-09-10", closures)[0].change, 15);
   assert.equal(insights.momentumSeries(centres, entries, platform_id, ["2026-09-10"], [closure("2026-09-04", "2026-09-06")])[0].points[0].value, null);
   const share = insights.audienceShareSeries([...centres, { id: "b", name: "B", color: "#6366f1" }], [...entries, { ...change(30, "2026-09-06"), centre_id: "b" }], platform_id, ["2026-09-06"], closures);
   assert.equal(share[0].points[0].value, 0);
   assert.equal(share[1].points[0].value, 100);
});

test("charts break lines at closures, mark them, and label closed days", () => {
   const centres = [{ id: centre_id, name: "Visible centre", color: "#10b981" }];
   const closures = [closure("2026-09-05", "2026-09-08")];
   const entries = [change(5000, "2026-09-03"), change(5100, "2026-09-04"), change(10, "2026-09-08"), change(25, "2026-09-10")];
   const props = { centres, entries, platformId: platform_id, platformName: "Telegram", days: monthDays("2026-09"), date: "2026-09-06", monthLabel: "September 2026", closures };
   const trend = renderToStaticMarkup(React.createElement(AudienceChart, { ...props, kind: "trend", fitTrend: true, connectGaps: true }));
   const line = trend.match(/<path d="([^"]*)" fill="none" stroke="#10b981" stroke-width="3"/)[1];
   assert.equal((line.match(/M/g) || []).length, 2);
   assert.match(trend, /Visible centre closed Sep 5/);
   assert.match(trend, /Visible centre new channel Sep 8/);
   const daily = renderToStaticMarkup(React.createElement(AudienceChart, { ...props, kind: "daily" }));
   assert.match(daily, />Closed</);
   const growth = renderToStaticMarkup(React.createElement(AudienceChart, { ...props, kind: "growth" }));
   assert.match(growth, /\+15</);
   const total = renderToStaticMarkup(React.createElement(AudienceChart, { ...props, kind: "total", platformId: "", platforms: [{ id: platform_id, name: "Telegram" }, { id: youtube, name: "YouTube" }],
      entries: [{ ...change(7, "2026-09-06"), platform_id: youtube }] }));
   assert.match(total, />1 closed</);
   assert.doesNotMatch(total, /· Partial total/);
});

function closureHarness({ closures = [], found = [], missing = false, writeError = null } = {}) {
   const calls = [];
   const route = load("app/api/erp/marketing/route.ts", {
      "next/server": { NextResponse: { json: (body, options) => ({ body, status: options?.status || 200 }) } },
      "@/lib/erp": { erpJsonError: (error) => ({ message: error.message, status: error.message === "Forbidden." ? 403 : 400 }) },
      "@/lib/marketingMetrics": metrics, "@/lib/marketingLogo": logos,
      "@/lib/erpAuth": { requireErpPermission: async () => ({ user: { id: "actor" }, staff: { role: "admin" } }), getErpPermissions: async () => ({ marketing: ["view", "manage"] }) },
      "@/lib/supabaseAdmin": { supabaseAdmin: {
         rpc: async (name, payload) => { calls.push({ name, payload }); return { error: null }; },
         from: (table) => {
            const query = {
               select: () => query, order: () => query, eq: (field, value) => { calls.push({ table, op: "eq", field, value }); return query; },
               gte: (field, value) => { calls.push({ table, op: "gte", field, value }); return query; },
               lt: (field, value) => { calls.push({ table, op: "lt", field, value }); return query; },
               lte: () => query, range: async () => ({ data: [], error: null }),
               limit: async () => ({ data: found, error: null }),
               insert: (payload) => { calls.push({ table, op: "insert", payload }); return { select: () => ({ single: async () => ({ data: { id: "new", ...payload }, error: writeError }) }) }; },
               update: (payload) => { calls.push({ table, op: "update", payload }); return { eq: () => ({ select: () => ({ single: async () => ({ data: payload, error: writeError }) }) }) }; },
               delete: () => ({ eq: async (field, value) => { calls.push({ table, op: "delete", value }); return { error: null }; } }),
               then: (resolve) => resolve(table === "marketing_closures" ? missing ? { data: null, error: { code: "42P01" } } : { data: closures, error: null } : { data: [], error: null }),
            };
            return query;
         },
      } },
   });
   return { route, calls };
}

test("reads include closures and still work before the closures table exists", async () => {
   const ready = await closureHarness({ closures: [closure("2026-09-10")] }).route.GET({ url: "https://app.test/api/erp/marketing?month=2026-09" });
   assert.equal(ready.status, 200);
   assert.equal(ready.body.closures.length, 1);
   assert.equal(ready.body.closuresReady, true);
   const missing = await closureHarness({ missing: true }).route.GET({ url: "https://app.test/api/erp/marketing?month=2026-09" });
   assert.equal(missing.status, 200);
   assert.equal(missing.body.closures.length, 0);
   assert.equal(missing.body.closuresReady, false);
});

test("marking a channel closed checks overlaps and counts in the closed days, and records the actor", async () => {
   const body = { action: "closure", centre_id, platform_id, closed_on: "2026-09-10", reason: "banned", note: "strike" };
   const saved = closureHarness();
   const result = await saved.route.POST({ json: async () => body });
   assert.equal(result.status, 200);
   const insert = saved.calls.find((call) => call.op === "insert");
   assert.equal(insert.payload.updated_by, "actor");
   assert.equal(insert.payload.reopened_on, null);
   assert.ok(saved.calls.some((call) => call.table === "marketing_entries" && call.op === "gte" && call.value === "2026-09-10"));
   assert.ok(!saved.calls.some((call) => call.op === "lt"));
   const conflict = await closureHarness({ found: [{ entry_date: "2026-09-12" }] }).route.POST({ json: async () => body });
   assert.equal(conflict.status, 400);
   assert.match(conflict.body.error, /2026-09-12/);
   const overlap = await closureHarness({ closures: [closure("2026-09-01")] }).route.POST({ json: async () => body });
   assert.match(overlap.body.error, /overlaps/);
   const reopened = closureHarness({ closures: [{ ...closure("2026-09-01"), id: "11111111-1111-1111-1111-111111111111" }] });
   const update = await reopened.route.POST({ json: async () => ({ ...body, id: "11111111-1111-1111-1111-111111111111", closed_on: "2026-09-01", reopened_on: "2026-09-15" }) });
   assert.equal(update.status, 200);
   assert.ok(reopened.calls.some((call) => call.op === "lt" && call.value === "2026-09-15"));
   assert.ok(reopened.calls.some((call) => call.op === "update"));
   const notSetUp = await closureHarness({ missing: true }).route.POST({ json: async () => body });
   assert.match(notSetUp.body.error, /marketing_closures.sql/);
   const constraint = await closureHarness({ writeError: { code: "23P01" } }).route.POST({ json: async () => body });
   assert.match(constraint.body.error, /overlaps/);
   const removed = closureHarness();
   assert.equal((await removed.route.POST({ json: async () => ({ action: "deleteClosure", id: "11111111-1111-1111-1111-111111111111" }) })).status, 200);
   assert.ok(removed.calls.some((call) => call.op === "delete"));
});

test("counts can't be saved on days a channel was closed, but closed cells can be cleared", async () => {
   const { route, calls } = closureHarness({ closures: [closure("2026-09-10")] });
   const blocked = await route.POST({ json: async () => ({ action: "saveEntries", changes: [change(100, "2026-09-09"), change(100, "2026-09-12")] }) });
   assert.equal(blocked.status, 400);
   assert.match(blocked.body.error, /2026-09-12/);
   assert.ok(!calls.some((call) => call.name));
   const cleared = await route.POST({ json: async () => ({ action: "saveEntries", changes: [change(100, "2026-09-09"), change(null, "2026-09-12")] }) });
   assert.equal(cleared.status, 200);
});

test("channel status shows a Closed badge only while the channel is closed and hides for viewers without history", () => {
   const Status = load("components/marketing/ChannelStatus.tsx", {
      react: React, "react/jsx-runtime": jsxRuntime, "@/components/ui/CalendarInput": { default: SharedPicker }, "@/lib/marketingMetrics": metrics, "./marketing.module.css": { default: {} },
   }).default;
   const base = { centreId: centre_id, platformId: platform_id, centreName: "Chilonzor", platformName: "YouTube", today: "2026-09-20", ready: true, onSave: async () => {}, onDelete: async () => {} };
   const closed = renderToStaticMarkup(React.createElement(Status, { ...base, closures: [closure("2026-09-10", null, { note: "strike" })], asOf: "2026-09-20", canManage: false }));
   assert.match(closed, /aria-label="Closed: Chilonzor on YouTube"/);
   assert.match(closed, /Closed since Sep 10, 2026 · Banned · strike/);
   assert.match(closed, /Still closed/);
   assert.doesNotMatch(closed, /Mark as closed/);
   const reopened = renderToStaticMarkup(React.createElement(Status, { ...base, closures: [closure("2026-09-10", "2026-09-15")], asOf: "2026-09-20", canManage: true }));
   assert.match(reopened, /aria-label="Channel status: Chilonzor on YouTube"/);
   assert.match(reopened, /New channel from Sep 15, 2026/);
   assert.match(reopened, /Mark as closed/);
   assert.equal(renderToStaticMarkup(React.createElement(Status, { ...base, closures: [], asOf: "2026-09-20", canManage: false })), "");
   assert.match(renderToStaticMarkup(React.createElement(Status, { ...base, closures: [], asOf: "2026-09-20", canManage: true, ready: false })), /marketing_closures.sql/);
});

test("weekly gains run Monday to Sunday, carry skipped weeks forward, and never count new platforms or closures", () => {
   const centres = [{ id: centre_id, name: "A", color: "#10b981" }];
   const other = "other-platform";
   const entries = [
      change(1000, "2026-08-31"), // Monday before the period: the first week's baseline.
      change(1010, "2026-09-02"), change(1030, "2026-09-06"), // Week 1 (Sep 1–6, cut by the period start): +30.
      // Week 2 (Sep 7–13): no Telegram count; another platform's first counts measure from its first in-week count.
      { ...change(500, "2026-09-08"), platform_id: other }, { ...change(520, "2026-09-12"), platform_id: other },
      change(1100, "2026-09-15"), // Week 3: +70 from Sep 6, plus the other platform's +5.
      { ...change(525, "2026-09-16"), platform_id: other },
   ];
   const result = insights.weeklyGains(centres, [platform_id, other], entries, "2026-09-01", "2026-09-30");
   assert.equal(result.weeks.map((week) => `${week.start}/${week.end}/${week.partial}`).join(" "), "2026-09-01/2026-09-06/true 2026-09-07/2026-09-13/false 2026-09-14/2026-09-20/true");
   assert.equal(result.series[0].values.join(), "30,20,75");
   assert.equal(result.series[0].platforms.join(), "1,1,2");
   // Summed weeks equal the period's Telegram growth.
   const telegram = insights.weeklyGains(centres, [platform_id], entries, "2026-09-01", "2026-09-30");
   assert.equal(telegram.series[0].values.map((value) => value ?? "").join(), "30,,70");
   // A new channel after a closure starts from its own first count, not as a loss.
   const closures = [closure("2026-09-09", "2026-09-14")];
   const reopened = insights.weeklyGains(centres, [platform_id], [change(5000, "2026-09-07"), change(5050, "2026-09-08"), change(10, "2026-09-14"), change(40, "2026-09-18")], "2026-09-07", "2026-09-20", closures);
   assert.equal(reopened.series[0].values.join(), "50,30");
   assert.equal(insights.weeklyGains(centres, [platform_id], [], "2026-09-01", "2026-09-30").weeks.length, 0);
});

test("weekly new subscribers draws a bar per centre per week, fades partial weeks, and averages full weeks only", () => {
   const centres = [{ id: centre_id, name: "Chilonzor", color: "#10b981" }, { id: "b", name: "Yunusobod", color: "#6366f1" }];
   const entries = [change(1000, "2026-08-31"), change(1030, "2026-09-06"), change(1050, "2026-09-13"), change(1100, "2026-09-16"),
      { ...change(400, "2026-08-31"), centre_id: "b" }, { ...change(380, "2026-09-13"), centre_id: "b" }];
   const gains = insights.weeklyGains(centres, [platform_id], entries, "2026-09-01", "2026-09-30");
   const html = renderToStaticMarkup(React.createElement(WeeklyChart.default, { gains, platformName: "Telegram", periodLabel: "September 2026", filename: "weekly.jpg" }));
   assert.equal((html.match(/<rect x="[^"]*" y="[^"]*" width="[^"]*" height="[^"]*" rx="3"/g) || []).length, 4);
   assert.match(html, /Chilonzor · Sep 7–13: \+20 new subscribers · 1 platform counted/);
   assert.match(html, /Yunusobod · Sep 7–13: -20 new subscribers/);
   assert.match(html, /fill-opacity="0.45"/);
   assert.match(html, /Sep 1–6\*/);
   assert.match(html, /avg \+20 per full week/);
   assert.match(html, /avg -20 per full week/);
   assert.doesNotMatch(html, /NaN|Infinity/);
   assert.equal(WeeklyChart.weekLabel("2026-11-30", "2026-12-06"), "Nov 30–Dec 6");
   const empty = renderToStaticMarkup(React.createElement(WeeklyChart.default, { gains: { weeks: [], series: [] }, platformName: "Telegram", periodLabel: "September 2026", filename: "weekly.jpg" }));
   assert.match(empty, /at least two different weeks/);
});

test("ranking orders centres by audience, shares ties, steps weekly for long periods, and lists overtakes", () => {
   const point = (date, value) => ({ date, value, platforms: value === null ? 0 : 1 });
   const days = metrics.dateRangeDays("2026-09-01", "2026-09-05");
   const totals = [
      { id: "a", name: "A", color: "#10b981", points: [100, 100, 100, 100, null].map((value, index) => point(days[index], value)) },
      { id: "b", name: "B", color: "#6366f1", points: [90, 100, 120, 130, null].map((value, index) => point(days[index], value)) },
      { id: "c", name: "C", color: "#f59e0b", points: [null, 50, 50, 140, null].map((value, index) => point(days[index], value)) },
   ];
   const ranking = insights.rankingOverTime(totals);
   assert.equal(ranking.dates.join(), "2026-09-01,2026-09-02,2026-09-03,2026-09-04"); // The empty last day is dropped.
   assert.equal(ranking.series[0].ranks.join(), "1,1,2,3");
   assert.equal(ranking.series[1].ranks.join(), "2,1,1,2");
   assert.equal(ranking.series[2].ranks.map((rank) => rank ?? "").join(), ",3,3,1");
   assert.equal(ranking.overtakes.map((item) => `${item.date} ${item.centre.name}>${item.passed.name}`).join("; "), "2026-09-04 C>A; 2026-09-04 C>B; 2026-09-03 B>A");
   // Long periods rank each Sunday and the last day.
   const long = metrics.dateRangeDays("2026-09-01", "2026-10-31");
   const weekly = insights.rankingOverTime([{ id: "a", name: "A", color: "#10b981", points: long.map((date) => point(date, 1)) }]);
   assert.equal(weekly.dates[0], "2026-09-06");
   assert.equal(weekly.dates.at(-1), "2026-10-31");
   assert.ok(weekly.dates.slice(0, -1).every((date) => new Date(`${date}T12:00:00Z`).getUTCDay() === 0));
   // A centre not counted yet on the latest day keeps its last total instead of dropping out of the ranking.
   const late = insights.rankingOverTime([
      { id: "a", name: "A", color: "#10b981", points: [500, null, null].map((value, index) => point(days[index], value)) },
      { id: "b", name: "B", color: "#6366f1", points: [400, 420, null].map((value, index) => point(days[index], value)) },
   ]);
   assert.equal(late.dates.length, 2);
   assert.equal(late.series[0].ranks.join(), "1,1");
   assert.equal(late.series[0].carried.join(), "false,true");
   assert.equal(late.overtakes.length, 0);
});

test("ranking chart draws positions, labels final places, and lists the latest overtakes", () => {
   const point = (date, value) => ({ date, value, platforms: 1 });
   const days = metrics.dateRangeDays("2026-09-01", "2026-09-03");
   const ranking = insights.rankingOverTime([
      { id: "a", name: "Chilonzor", color: "#10b981", points: [300, 300, 300].map((value, index) => point(days[index], value)) },
      { id: "b", name: "Yunusobod", color: "#6366f1", points: [200, 310, 320].map((value, index) => point(days[index], value)) },
   ]);
   const html = renderToStaticMarkup(React.createElement(RankChart.default, { ranking, platformName: "All platforms", periodLabel: "September 2026", filename: "ranking.jpg" }));
   assert.match(html, />#1</);
   assert.match(html, />#2</);
   assert.match(html, /Yunusobod · Sep 2: #1 · 310 subscribers/);
   assert.match(html, /Sep 2 · <\/tspan><tspan fill="#6366f1" font-weight="600">Yunusobod<\/tspan> overtook <tspan fill="#10b981" font-weight="600">Chilonzor/);
   assert.match(html, /OVERTAKES IN THIS PERIOD/);
   assert.match(html, /audience size each day/);
   assert.doesNotMatch(html, /NaN|Infinity/);
   const calm = renderToStaticMarkup(React.createElement(RankChart.default, { ranking: insights.rankingOverTime([{ id: "a", name: "Chilonzor", color: "#10b981", points: days.map((date) => point(date, 5)) }]), platformName: "Telegram", periodLabel: "September 2026", filename: "ranking.jpg" }));
   assert.match(calm, /No centre overtook another/);
});

test("platform mix splits each centre's audience by platform at the period's start and latest counted day", () => {
   const centres = [{ id: centre_id, name: "A", color: "#10b981" }];
   const yt = "yt";
   const entries = [change(300, "2026-08-28"), { ...change(100, "2026-08-30"), platform_id: yt }, change(400, "2026-09-10"), { ...change(600, "2026-09-12"), platform_id: yt }, change(999, "2026-10-01")];
   const [mix] = insights.platformMix(centres, [platform_id, yt], entries, "2026-09-01", "2026-09-30");
   assert.equal(mix.start.date, "2026-09-01");
   assert.equal(mix.start.total, 400);
   assert.equal(mix.start.parts.map((part) => `${part.platformId}:${part.share}`).join(), `${platform_id}:75,yt:25`);
   assert.equal(mix.end.date, "2026-09-12"); // The latest counted day, not the end of the month.
   assert.equal(mix.end.total, 1000);
   // Telegram 75% → 40% and YouTube 25% → 60%: equal moves, so the first platform is named.
   assert.equal(mix.shift.platformId, platform_id);
   assert.equal(mix.shift.points, -35);
   // Uncounted and closed platforms are reported, not counted as zero.
   const [partial] = insights.platformMix(centres, [platform_id, yt, "tiktok"], entries, "2026-08-29", "2026-09-30", [{ ...closure("2026-09-11"), platform_id: yt }]);
   assert.equal(partial.start.uncounted.join(), "yt,tiktok");
   assert.equal(partial.end.closed.join(), "yt");
   assert.equal(partial.end.total, 400);
   assert.equal(partial.end.parts[0].share, 100);
   const [empty] = insights.platformMix(centres, [platform_id], [], "2026-09-01", "2026-09-30");
   assert.equal(empty.start.total, 0);
   assert.equal(empty.shift, null);
});

test("platform mix chart stacks shares, uses brand colours, and notes closed or uncounted platforms", () => {
   const platforms = [{ id: platform_id, name: "Telegram" }, { id: "yt", name: "YouTube" }, { id: "x1", name: "Odnoklassniki" }, { id: "x2", name: "Threads" }];
   const colors = MixChart.platformColors(platforms);
   assert.equal(colors.get(platform_id), "#29a9eb");
   assert.equal(colors.get("yt"), "#ef4444");
   assert.notEqual(colors.get("x1"), colors.get("x2"));
   const centres = [{ id: centre_id, name: "Chilonzor", color: "#10b981" }];
   const entries = [change(300, "2026-08-28"), { ...change(100, "2026-08-30"), platform_id: "yt" }, change(400, "2026-09-10"), { ...change(600, "2026-09-12"), platform_id: "yt" }];
   const mix = insights.platformMix(centres, platforms.map((platform) => platform.id), entries, "2026-09-01", "2026-09-30");
   const html = renderToStaticMarkup(React.createElement(MixChart.default, { mix, platforms, periodLabel: "September 2026", filename: "mix.jpg" }));
   assert.match(html, />75%</);
   assert.match(html, />60%</);
   assert.match(html, /Start · Sep 1/);
   assert.match(html, /Latest · Sep 12/);
   assert.match(html, /Chilonzor · YouTube · Sep 12: 600 \(60.0%\)/);
   assert.match(html, /Biggest shift: <tspan fill="#29a9eb" font-weight="600">Telegram<\/tspan> −35.0 pts/);
   assert.match(html, /Odnoklassniki, Threads not counted at start/);
   assert.doesNotMatch(html, /NaN|Infinity/);
});

test("one counting rule: a count stands until the next one, on the same channel, up to the latest counted day", () => {
   const centres = [{ id: centre_id, name: "A", color: "#10b981" }, { id: "second", name: "B", color: "#6366f1" }];
   const entries = [change(100, "2026-09-01"), change(120, "2026-09-04"), { ...change(50, "2026-09-02"), centre_id: "second" }, { ...change(999, "2026-09-03"), platform_id: "other" }];
   const series = metrics.carriedSeries(centres, entries, platform_id, metrics.dateRangeDays("2026-08-31", "2026-09-06"));
   assert.equal(series[0].points.map((point) => point.value ?? "").join(), ",100,100,100,120,,");
   assert.equal(series[0].points.map((point) => point.countedOn ?? "").join(), ",2026-09-01,2026-09-01,2026-09-01,2026-09-04,,");
   // B is carried up to Sep 4, the latest day anyone was counted on this platform; never into later days.
   assert.equal(series[1].points.map((point) => point.value ?? "").join(), ",,50,50,50,,");
   // A closed channel's count never carries into the closure or the new channel.
   const closures = [closure("2026-09-03", "2026-09-05")];
   const closed = metrics.carriedSeries(centres.slice(0, 1), [...entries, change(7, "2026-09-06")], platform_id, metrics.dateRangeDays("2026-09-01", "2026-09-06"), closures);
   assert.equal(closed[0].points.map((point) => point.value ?? "").join(), "100,100,,,,7");
   assert.equal(closed[0].points.map((point) => point.closed).join(), "false,false,true,true,false,false");
   const single = metrics.countOn(entries, "second", platform_id, "2026-09-30");
   assert.equal(single.value, 50);
   assert.equal(single.countedOn, "2026-09-02");
});

test("the daily total, total audience line, snapshot and ranking agree on every day", () => {
   const centres = [{ id: centre_id, name: "A", color: "#10b981" }, { id: "second", name: "B", color: "#6366f1" }];
   const platforms = [{ id: platform_id, name: "Telegram" }, { id: youtube, name: "YouTube" }, { id: "never", name: "TikTok" }];
   const entries = [change(100, "2026-09-01"), { ...change(40, "2026-09-02"), platform_id: youtube }, change(130, "2026-09-05"),
      { ...change(500, "2026-09-03"), centre_id: "second" }, { ...change(20, "2026-09-05"), centre_id: "second", platform_id: youtube }];
   const days = metrics.dateRangeDays("2026-09-01", "2026-09-05");
   const line = insights.totalAudienceSeries(centres, platforms.map((platform) => platform.id), entries, days);
   for (const [index, date] of days.entries()) {
      const totals = metrics.dailyAudienceTotals(centres, platforms, entries, date);
      assert.deepEqual(totals.map((row) => row.value), line.map((centre) => centre.points[index].value), date);
   }
   const sep4 = metrics.dailyAudienceTotals(centres, platforms, entries, "2026-09-04");
   assert.equal(sep4[0].value, 140);
   assert.equal(JSON.stringify(sep4[0].earlier), JSON.stringify([{ name: "Telegram", countedOn: "2026-09-01" }, { name: "YouTube", countedOn: "2026-09-02" }]));
   assert.equal(sep4[0].uncounted.join(), "TikTok");
   assert.equal(sep4[1].value, 500);
   const ranking = insights.rankingOverTime(line);
   assert.equal(ranking.series[1].values.at(-1), 520);
   assert.equal(ranking.series[0].carried.join(), "false,false,true,true,false");
   const html = renderToStaticMarkup(React.createElement(AudienceChart, { kind: "total", centres, entries, platforms, platformId: "", platformName: "All platforms",
      days: monthDays("2026-09"), date: "2026-09-04", monthLabel: "September 2026" }));
   assert.match(html, /Telegram from Sep 1 · YouTube from Sep 2 · TikTok not counted yet · Partial total/);
   const snapshot = renderToStaticMarkup(React.createElement(AudienceChart, { kind: "daily", centres, entries, platformId: platform_id, platformName: "Telegram",
      days: monthDays("2026-09"), date: "2026-09-04", monthLabel: "September 2026" }));
   assert.match(snapshot, /A: 100/);
   assert.match(snapshot, /Last counted Tue Sep 1/);
   const first = renderToStaticMarkup(React.createElement(AudienceChart, { kind: "change", centres, entries: [...entries, change(110, "2026-09-03")], platformId: platform_id, platformName: "Telegram",
      days: monthDays("2026-09"), date: "2026-09-03", monthLabel: "September 2026" }));
   assert.match(first, />\+10<\/text>/);
   assert.match(first, /vs Tue Sep 1 · 2 days earlier/);
   assert.match(first, />First count<\/text>/);
   assert.match(first, /No earlier count to compare with/);
});

test("growth comparisons say Closed for a channel closed on the end date", () => {
   const centres = [{ id: centre_id, name: "A", color: "#10b981" }];
   const row = insights.comparisonGrowth(centres, [change(100, "2026-09-01"), change(120, "2026-09-03")], platform_id, "2026-09-01", "2026-09-10", [closure("2026-09-05")])[0];
   assert.equal(row.change, null);
   assert.equal(row.closed, true);
   assert.equal(insights.comparisonGrowth(centres, [change(100, "2026-09-01")], platform_id, "2026-09-01", "2026-09-10")[0].closed, false);
});
