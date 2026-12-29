import { isCarId, isLivery } from "@apex/shared";
import { profile, requireUser } from "@/lib/server/auth";
import { db } from "@/lib/server/db";
import { ApiError, body, route } from "@/lib/server/http";

/** Select a car and the livery it wears. */
export const PUT = route(async (req) => {
  const user = await requireUser();
  const { carId, livery } = await body(req);
  if (!isCarId(carId) || !isLivery(livery)) throw new ApiError(400, "Unknown car or livery");
  const owned = await db.garageCar.updateMany({ where: { userId: user.id, carId }, data: { livery } });
  if (owned.count === 0) throw new ApiError(403, "That car is not in your garage");
  return profile(await db.user.update({ where: { id: user.id }, data: { selectedCar: carId } }));
});
