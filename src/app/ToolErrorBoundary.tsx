import { CircleX } from "lucide-react";
import { Component, Fragment, type ReactNode } from "react";
import { Banner, Button, ToolHeader } from "../shared/ui";
import styles from "./App.module.css";

/**
 * Contains a render error to the tool that threw it. Without this, React
 * unmounts the whole app and the window goes blank. "Reload tool" remounts it
 * from scratch (its input is lost: it may be what made it crash).
 */
export class ToolErrorBoundary extends Component<{ title: string; children: ReactNode }, { error: Error | null; resets: number }> {
  state = { error: null as Error | null, resets: 0 };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(error);
  }

  render() {
    const { error, resets } = this.state;
    // A new key on reset remounts the tool with fresh state.
    if (!error) return <Fragment key={resets}>{this.props.children}</Fragment>;
    return (
      <>
        <ToolHeader title={this.props.title} />
        <div className={styles.crashed}>
          <Banner tone="error">
            <CircleX size={14} aria-hidden /> This tool hit an unexpected error: {error.message || String(error)}
          </Banner>
          <Button variant="primary" onClick={() => this.setState({ error: null, resets: resets + 1 })}>
            Reload tool
          </Button>
        </div>
      </>
    );
  }
}
