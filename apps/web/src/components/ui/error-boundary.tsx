"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { AlertTriangle, RefreshCw } from "lucide-react";

interface ErrorBoundaryProps {
  children: ReactNode;
  /** 点击“重试”后的额外回调（如切换视图、重置查询）。 */
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * 视图级错误边界：捕获子树渲染期抛出的异常，展示可恢复的兜底界面，
 * 避免单个视图崩溃导致整个应用白屏。切换视图时通过 key 变化自动重置。
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("ErrorBoundary caught:", error, info.componentStack);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, error: null });
    this.props.onReset?.();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
        <div className="grid h-14 w-14 place-items-center rounded-2xl bg-destructive/10 text-destructive">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          <h3 className="text-base font-semibold">该视图渲染出错</h3>
          <p className="max-w-md text-sm text-muted-foreground">
            页面其余部分仍可正常使用。你可以重试当前视图，或切换到其他视图。
          </p>
        </div>
        {this.state.error && (
          <pre className="max-w-lg overflow-x-auto rounded-lg border bg-muted/40 p-3 text-left text-[11px] text-muted-foreground">
            {this.state.error.message}
          </pre>
        )}
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={this.handleReset}>
            <RefreshCw className="h-4 w-4" />
            重试
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (typeof window !== "undefined") window.location.reload();
            }}
          >
            刷新页面
          </Button>
        </div>
      </div>
    );
  }
}
