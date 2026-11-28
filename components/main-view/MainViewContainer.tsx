"use client";

import type { CSSProperties, ReactNode, Ref } from "react";
import styles from "./main-view.module.css";

export interface MainViewContainerProps {
  children: ReactNode;
  containerRef?: Ref<HTMLDivElement>;
  tabIndex?: number;
  style?: CSSProperties;
}

export function MainViewContainer({ children, containerRef, tabIndex, style }: MainViewContainerProps) {
  return (
    <div ref={containerRef} tabIndex={tabIndex} className={styles.container} style={style}>
      {children}
    </div>
  );
}
