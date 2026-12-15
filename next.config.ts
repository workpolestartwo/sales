import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Keep each visited screen for 30 seconds, so switching between tabs is instant instead of
    // reloading every time. Any save (log, plan, client edit…) still refreshes straight away,
    // because every server action calls revalidatePath, which clears these saved screens.
    staleTimes: { dynamic: 30 },
  },
};

export default nextConfig;
