// Hardcoded User IDs
export const USER_IDS = {
  user1: "f00ee212-1e5e-4e23-a35b-9becde8be856",
  user2: "856abd40-7356-4431-9160-fd5e3cf10ea5",
};

// Get user_id from URL and pass in header
export function getUserIdFromUrl(url: URL): { "user-id": string } | null {
  const userId = url.searchParams.get("user_id");
  if (!userId) return null;
  return { "user-id": userId };
}

// Pass user_id in header
export function createUserHeader(userId: string) {
  return {
    "Content-Type": "application/json",
    "user-id": userId,
    "ngrok-skip-browser-warning": "true",
  };
}