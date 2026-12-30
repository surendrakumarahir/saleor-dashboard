import { Box, type BoxProps } from "@saleor/macaw-ui-next";
import type * as React from "react";

import styles from "./RightSidebar.module.css";

interface DetailPageLayoutRightSidebarProps extends BoxProps {
  children: React.ReactNode;
}

export const RightSidebar = ({
  children,
  className,
  ...props
}: DetailPageLayoutRightSidebarProps) => (
  <Box
    borderColor="default1"
    height="100%"
    overflowY="auto"
    className={`hide-scrollbar ${styles.sidebar}${className ? ` ${className}` : ""}`}
    gridColumn={"8"}
    gridRow={{ mobile: "6", tablet: "full", desktop: "full" }}
    paddingBottom={6}
    {...props}
  >
    {children}
  </Box>
);
