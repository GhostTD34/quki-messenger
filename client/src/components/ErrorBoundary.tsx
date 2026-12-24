import React from 'react';
import { RefreshCw } from 'lucide-react';
import { QukiLogo } from './QukiLogo';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Непредвиденная ошибка интерфейса',
    };
  }

  componentDidCatch(error: Error) {
    // Keep console visibility for debugging without crashing the entire page silently
    console.error('Quki ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="h-full w-full quki-ambient flex items-center justify-center p-5">
        <div className="w-full max-w-[380px] glass-modal rounded-3xl p-6 text-center space-y-4">
          <div className="w-fit mx-auto p-1.5 rounded-2xl glass-card">
            <QukiLogo size={52} className="rounded-xl" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-[19px] font-semibold text-tg-text">Что-то пошло не так</h1>
            <p className="text-[13px] text-tg-muted leading-relaxed">
              Произошла ошибка при отображении экрана. Перезагрузите приложение, чтобы продолжить.
            </p>
            {this.state.message && (
              <p className="text-[11.5px] text-tg-subtle bg-tg-surface rounded-xl px-3 py-2 break-words mt-2">
                {this.state.message}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="w-full h-10 rounded-xl glass-btn-accent text-[13.5px] font-medium inline-flex items-center justify-center gap-2 hover:brightness-105"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Перезагрузить</span>
          </button>
        </div>
      </div>
    );
  }
}
