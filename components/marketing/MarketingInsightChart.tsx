"use client";

import { useRef, useState, type ReactNode, type ReactElement, type SVGProps } from "react";
import { dateTicks, niceTicks, spreadLabels } from "@/lib/marketingMetrics";
import type { AudienceSeries } from "@/lib/marketingInsights";
import LineChartInteraction from "./LineChartInteraction";
import styles from "./marketing.module.css";

export const number = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 2 });
export const signed = (value: number) => `${value > 0 ? "+" : ""}${number(value)}`;
export const labelLines = (value: string, length = 30) => {
   const lines = value.match(new RegExp(`.{1,${length}}`, "g")) || [value];
   return lines.length > 2 ? [lines[0], `${lines[1].slice(0, -1)}…`] : lines;
};
/** One line of at most `length` characters, ending in "…" when cut. */
export const shortName = (value: string, length = 17) => value.length > length ? `${value.slice(0, length - 1).trimEnd()}…` : value;

export function InsightChart({ title, subtitle, toolbar, footer, filename, hasData, emptyMessage, width = 1100, height, children, interaction }: {
   title: string; subtitle: string; toolbar: string; footer: string; filename: string;
   hasData: boolean; emptyMessage: string; width?: number; height: number; children: ReactNode;
   interaction?: Omit<Parameters<typeof LineChartInteraction>[0], "children" | "height" | "label">;
}) {
   const svg = useRef<SVGSVGElement>(null);
   const [exporting, setExporting] = useState(false);
   const [error, setError] = useState("");

   async function exportJpg() {
      if (!svg.current) return;
      setExporting(true); setError("");
      let sourceUrl: string | undefined;
      let downloadUrl: string | undefined;
      try {
         const exported = svg.current.cloneNode(true) as SVGSVGElement;
         exported.querySelectorAll("[data-chart-interaction]").forEach((element) => element.remove());
         sourceUrl = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(exported)], { type: "image/svg+xml;charset=utf-8" }));
         const picture = new Image();
         picture.src = sourceUrl;
         await picture.decode();
         const canvas = document.createElement("canvas");
         canvas.width = width * 2; canvas.height = height * 2;
         const context = canvas.getContext("2d");
         if (!context) throw new Error("Image export is unavailable in this browser.");
         context.fillStyle = "#0b1220"; context.fillRect(0, 0, canvas.width, canvas.height);
         context.drawImage(picture, 0, 0, canvas.width, canvas.height);
         const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Could not create the JPG.")), "image/jpeg", 0.96));
         downloadUrl = URL.createObjectURL(blob);
         const anchor = document.createElement("a");
         anchor.href = downloadUrl; anchor.download = filename;
         document.body.appendChild(anchor); anchor.click(); anchor.remove();
      } catch (cause) { setError(cause instanceof Error ? cause.message : "JPG export failed. Please retry."); }
      finally {
         if (sourceUrl) URL.revokeObjectURL(sourceUrl);
         if (downloadUrl) { const url = downloadUrl; window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
         setExporting(false);
      }
   }

   const wrapPlot = (plot: ReactElement<SVGProps<SVGSVGElement>>) => interaction ? <LineChartInteraction {...interaction} height={height} label={title}>{plot}</LineChartInteraction> : plot;

   return <article className={styles.chartCard}>
      <div className={styles.chartToolbar}><span>{toolbar}</span><button disabled={!hasData || exporting} onClick={() => void exportJpg()}>{exporting ? "Exporting…" : "↓ Export JPG"}</button></div>
      {!hasData ? <div className={styles.chartEmpty}><h3>{title}</h3><p>{emptyMessage}</p></div> :
         <div className={styles.chartScroll}>{wrapPlot(<svg ref={svg} xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${title}, ${subtitle}`} style={{ width: "100%", height: "auto", minWidth: width > 1100 ? width : 600, display: "block", fontFamily: "Arial, Helvetica, sans-serif" }}>
            <title>{`${title} — ${subtitle}`}</title><desc>{footer}</desc>
            <rect width={width} height={height} rx="18" fill="#0b1220" />
            <rect x="40" y="38" width="4" height="55" rx="2" fill="#34d399" />
            <text x="60" y="62" fill="#f8fafc" fontSize="26" fontWeight="700">{title}</text>
            <text x="60" y="90" fill="#94a3b8" fontSize="15">{labelLines(subtitle, 100).map((line, index) => <tspan key={index} x="60" dy={index ? 19 : 0}>{line}</tspan>)}</text>
            {children}
            <line x1="40" x2={width - 40} y1={height - 60} y2={height - 60} stroke="#263247" />
            <text x="40" y={height - 38} fill="#94a3b8" fontSize="11">{labelLines(`MARKETING METRICS / ${footer}`, Math.floor((width - 80) / 6.5)).map((line, index) => <tspan key={index} x="40" dy={index ? 17 : 0}>{line}</tspan>)}</text>
         </svg>)}</div>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
   </article>;
}

/** Most counts to mark with dots; longer periods show only the line and its end point. */
export const MAX_DOT_DAYS = 45;

export function InsightLines({ title, subtitle, toolbar, footer, filename, emptyMessage, series, days, axisLabel, percent = false }: {
   title: string; subtitle: string; toolbar: string; footer: string; filename: string; emptyMessage: string;
   series: AudienceSeries; days: string[]; axisLabel: string; percent?: boolean;
}) {
   const values = series.flatMap((centre) => centre.points.flatMap((point) => point.value === null ? [] : [point.value]));
   const scale = niceTicks(values.length ? Math.min(...values) : 0, values.length ? Math.max(...values) : 1);
   // Percentage shares cannot leave 0–100, even for a constant series.
   const min = percent ? Math.max(0, scale.min) : scale.min;
   const max = percent ? Math.min(100, scale.max) : scale.max;
   const left = 190;
   const right = 840;
   const x = (index: number) => left + index / Math.max(days.length - 1, 1) * (right - left);
   const y = (value: number) => 425 - (value - min) / (max - min) * 260;
   const valueLabel = (value: number) => percent ? `${number(value)}%` : signed(value);
   const endLabel = (value: number) => percent ? `${number(Number(value.toFixed(1)))}%` : signed(Math.round(value));
   const height = 520;
   const dots = days.length <= MAX_DOT_DAYS;
   // Each line is named at its last value, nudged apart where lines end close together.
   const ends = series.flatMap((centre) => {
      const index = centre.points.findLastIndex((point) => point.value !== null);
      return index < 0 ? [] : [{ centre, index, value: centre.points[index].value! }];
   });
   const labelY = spreadLabels(ends.map((end) => y(end.value) + 4), 17, 160, 432);
   return <InsightChart {...{ title, subtitle, toolbar, footer: dots ? footer : `${footer} Dots are hidden for periods over ${MAX_DOT_DAYS} days.`, filename, emptyMessage, height }} hasData={values.length > 0} interaction={{ series, days, left, right, unit: axisLabel, percent, signed: !percent }}>
      {scale.ticks.filter((value) => value >= min && value <= max).map((value) => <g key={value}><line x1={left} x2={right} y1={y(value)} y2={y(value)} stroke="#263247" strokeDasharray="4 6" /><text x={left - 16} y={y(value) + 5} textAnchor="end" fill="#94a3b8" fontSize="13">{value.toLocaleString("en-US", { minimumFractionDigits: scale.decimals, maximumFractionDigits: scale.decimals })}{percent ? "%" : ""}</text></g>)}
      {min <= 0 && max >= 0 && <line x1={left} x2={right} y1={y(0)} y2={y(0)} stroke="#64748b" />}
      <text x={left} y="137" fill="#94a3b8" fontSize="12">{axisLabel}</text>
      {dateTicks(days).map((tick) => <text key={tick.index} x={x(tick.index)} y="451" textAnchor="middle" fill="#94a3b8" fontSize="12">{tick.label}</text>)}
      {series.map((centre) => {
         let previous = false;
         const path = centre.points.map((point, index) => {
            if (point.value === null) { previous = false; return ""; }
            const part = `${previous ? "L" : "M"}${x(index)},${y(point.value)}`;
            previous = true; return part;
         }).join(" ");
         return <g key={centre.id}>
            <path d={path} fill="none" stroke={centre.color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            {centre.points.map((point, index) => point.value !== null && point.fresh !== false
               // Without dots, a count with no line to either side would vanish, so it keeps its dot.
               && (dots || (centre.points[index - 1]?.value == null && centre.points[index + 1]?.value == null)) && <circle key={point.date} cx={x(index)} cy={y(point.value)} r="4" fill={centre.color} stroke="#0b1220" strokeWidth="1.5"><title>{`${centre.name} · ${point.date}: ${valueLabel(point.value)}`}</title></circle>)}
         </g>;
      })}
      {ends.map((end, order) => <g key={end.centre.id}>
         <circle cx={x(end.index)} cy={y(end.value)} r="4.5" fill={end.centre.color} stroke="#0b1220" strokeWidth="1.5" />
         <text x={right + 14} y={labelY[order]} fill={end.centre.color} fontSize="13" fontWeight="600">
            <title>{`${end.centre.name}: ${valueLabel(end.value)}`}</title>{shortName(end.centre.name)}<tspan fill="#94a3b8" fontWeight="400"> {endLabel(end.value)}</tspan>
         </text>
      </g>)}
   </InsightChart>;
}
