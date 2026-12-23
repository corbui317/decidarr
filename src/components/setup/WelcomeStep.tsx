import Logo from '../Logo';

interface WelcomeStepProps {
  onGetStarted: () => void;
}

export default function WelcomeStep({ onGetStarted }: WelcomeStepProps) {
  return (
    <div className="text-center">
      <Logo className="mx-auto mb-5 h-16 w-16" />
      <h1 className="font-display text-2xl sm:text-3xl font-extrabold mb-3">Welcome to Decidarr</h1>
      <p className="text-decidarr-text mb-2">Your personal movie and TV show randomizer</p>
      <p className="text-decidarr-text-muted text-sm mb-8">
        Sign in with Plex as the server owner to get started.
      </p>
      <button
        onClick={onGetStarted}
        className="btn btn-primary w-full"
      >
        Get Started
      </button>
    </div>
  );
}
