"use client";

import ReactECharts from "echarts-for-react";

type Bin = { conf: number; acc: number; n: number };

/** Shown confidence vs how often the top guess was right. Points sized by how many guesses they hold. */
export function CalibrationChart({ bins }: { bins: Bin[] }) {
  const max = Math.max(...bins.map((b) => b.n));
  const option = {
    animationDuration: 500,
    grid: { left: 56, right: 20, top: 16, bottom: 48 },
    textStyle: { fontFamily: "var(--font-atkinson), sans-serif", color: "#474b66" },
    xAxis: { type: "value", min: 0, max: 100, name: "Confidence shown (%)", nameLocation: "middle", nameGap: 30, axisLine: { lineStyle: { color: "#8e8371" } }, splitLine: { lineStyle: { color: "#dcd1bc" } } },
    yAxis: { type: "value", min: 0, max: 100, name: "Right (%)", nameLocation: "middle", nameGap: 38, axisLine: { lineStyle: { color: "#8e8371" } }, splitLine: { lineStyle: { color: "#dcd1bc" } } },
    tooltip: {
      trigger: "item",
      formatter: (p: { data: number[] }) => `Shown ${p.data[0].toFixed(0)}%, right ${p.data[1].toFixed(0)}% (${p.data[2]} guesses)`,
    },
    series: [
      { type: "line", data: [[0, 0], [100, 100]], symbol: "none", lineStyle: { color: "#8e8371", type: "dashed", width: 1.5 }, silent: true },
      {
        type: "scatter",
        data: bins.map((b) => [b.conf * 100, b.acc * 100, b.n]),
        symbolSize: (d: number[]) => 8 + 22 * Math.sqrt(d[2] / max),
        itemStyle: { color: "#26357a", borderColor: "#f5efe3", borderWidth: 1.5 },
      },
    ],
  };
  return (
    <figure className="panel mt-4 p-3">
      <ReactECharts option={option} style={{ height: 300 }} opts={{ renderer: "svg" }} aria-hidden="true" />
      <figcaption className="sr-only">
        {bins.map((b) => `Shown ${Math.round(b.conf * 100)}%, right ${Math.round(b.acc * 100)}% across ${b.n} guesses.`).join(" ")}
      </figcaption>
    </figure>
  );
}
