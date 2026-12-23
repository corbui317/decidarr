import { Check } from 'lucide-react';

interface CompleteStepProps {
  onStartExploring: () => void;
}

export default function CompleteStep({ onStartExploring }: CompleteStepProps) {
  return (
    <div className="text-center">
      <div className="w-16 h-16 bg-decidarr-success/10 rounded-full flex items-center justify-center mx-auto mb-6">
        <Check className="h-8 w-8 text-decidarr-success" aria-hidden="true" />
      </div>
      <h2 className="text-2xl font-bold text-decidarr-text mb-2">You&apos;re All Set!</h2>
      <p className="text-decidarr-text-muted mb-8">Decidarr is ready to help you discover your next watch.</p>
      <button
        onClick={onStartExploring}
        className="btn btn-primary w-full"
      >
        Start Exploring
      </button>
    </div>
  );
}
