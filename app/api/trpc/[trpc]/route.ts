import { auth } from "@clerk/nextjs/server";
import { createTrpcHandler } from "@/server/api/http";

const handler = createTrpcHandler({
  resolveUserId: async () => {
    const { userId } = await auth();
    return userId;
  },
});

export { handler as GET, handler as POST };
