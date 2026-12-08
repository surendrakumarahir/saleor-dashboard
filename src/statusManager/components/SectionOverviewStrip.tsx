import { Box, Text } from "@saleor/macaw-ui-next";

import styles from "./StatusHubPage.module.css";

export interface OverviewMetric {
  label: string;
  value: string | number;
  tone?: "default" | "success" | "warning" | "danger";
}

interface SectionOverviewStripProps {
  metrics: OverviewMetric[];
}

export const SectionOverviewStrip = ({ metrics }: SectionOverviewStripProps) => (
  <div className={styles.kpiGrid}>
    {metrics.map(metric => {
      const color =
        metric.tone === "success"
          ? "success1"
          : metric.tone === "warning"
            ? "warning1"
            : metric.tone === "danger"
              ? "critical1"
              : "default1";

      return (
        <div key={metric.label} className={styles.kpiCard} style={{ cursor: "default" }}>
          <Text size={2} color="default2">
            {metric.label}
          </Text>
          <Box marginTop={1}>
            <Text size={5} fontWeight="bold" color={color}>
              {metric.value}
            </Text>
          </Box>
        </div>
      );
    })}
  </div>
);
