import { Component, ErrorInfo, ReactNode } from 'react';

interface MuseumErrorBoundaryProps {
  children: ReactNode;
  onRetry: () => void;
  onOpen2D: () => void;
  onOpenAdmin: () => void;
}

interface MuseumErrorBoundaryState {
  hasError: boolean;
  message: string | null;
}

/**
 * Recoverable error boundary around the 3D museum scene so WebGL/memory
 * interruptions on constrained devices never leave visitors on a blank screen.
 */
export class MuseumErrorBoundary extends Component<
  MuseumErrorBoundaryProps,
  MuseumErrorBoundaryState
> {
  state: MuseumErrorBoundaryState = { hasError: false, message: null };

  static getDerivedStateFromError(error: Error): MuseumErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unable to initialize the 3D museum view.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[Galerie] 3D scene error:', error, info.componentStack);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: null });
    this.props.onRetry();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center bg-[#12100E] px-6 text-center text-[#F5F1E8]">
        <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#D4A373]">
          Graphics Recovery
        </p>
        <h2 className="mt-2 font-serif text-3xl font-normal">3D View Interrupted</h2>
        <p className="mt-2 max-w-md text-sm text-[#B3AA9C]">
          {this.state.message ?? 'Your device ran out of graphics memory while loading the museum.'}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={this.handleRetry}
            className="h-10 bg-[#F5F1E8] px-5 text-xs font-medium text-[#141311] hover:bg-[#D4A373] cursor-pointer"
          >
            Retry 3D World
          </button>
          <button
            type="button"
            onClick={this.props.onOpen2D}
            className="h-10 border border-[#F5F1E8]/25 px-5 text-xs font-medium text-[#F5F1E8] hover:bg-[#F5F1E8]/10 cursor-pointer"
          >
            Open 2D Gallery
          </button>
          <button
            type="button"
            onClick={this.props.onOpenAdmin}
            className="h-10 border border-[#F5F1E8]/25 px-5 text-xs font-medium text-[#F5F1E8] hover:bg-[#F5F1E8]/10 cursor-pointer"
          >
            Manage Photos
          </button>
        </div>
      </div>
    );
  }
}
