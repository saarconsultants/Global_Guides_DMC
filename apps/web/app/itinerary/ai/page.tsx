import type { Metadata } from 'next';
import { AiPlannerScreen } from '@/components/itinerary/ai-planner';
import { flightsEnabled } from '@/lib/flags';

export const metadata: Metadata = { title: 'Plan with AI' };

// Server page so the planner reads the one flights flag (FLIGHTS_ENABLED or its public twin).
export default function AiPlannerPage() {
  return <AiPlannerScreen flightsOn={flightsEnabled()} />;
}
