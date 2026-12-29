"use client";
import { Flag, Gamepad2, Trophy, Users, Wrench } from "lucide-react";
import { CARS, TRACK_NAME } from "@apex/shared";
import { useGame } from "@/game/store";
import { SOLO_SITE } from "@/lib/site";
import { go, playSolo, withProfile } from "./actions";
import { DifficultyPicker, Swatch } from "./primitives";

export function MainMenu() {
  const carId = useGame((s) => s.carId);
  const livery = useGame((s) => s.livery);
  return (
    <div className="absolute inset-0 flex flex-col justify-between p-5 md:justify-center md:p-14 short:p-5">
      <h1 className="rise w-fit pt-14 md:pt-0">
        <span className="sr-only">Street Apex</span>
        <span aria-hidden className="block text-[clamp(3.4rem,8.2vw,7.4rem)] font-black italic uppercase leading-[0.82] tracking-[-0.015em] drop-shadow-[0_4px_30px_rgba(20,8,24,.6)] [font-stretch:58%] short:text-[3.2rem]">
          Street<br className="short:hidden" /> Apex
        </span>
        <span aria-hidden className="taxi-strip mt-4 block w-full rounded-[2px] short:mt-2" />
      </h1>

      <nav aria-label="Main menu" className="pointer-events-auto w-full space-y-2.5 md:mt-9 md:w-[330px] short:mt-4 short:space-y-1.5">
        <button className="btn btn-primary rise w-full !justify-start !text-lg" style={{ animationDelay: "60ms" }} onClick={playSolo}>
          <Flag size={20} /> PLAY SOLO
        </button>
        <DifficultyPicker />
        {!SOLO_SITE && (
          <button className="btn btn-glass rise w-full !justify-start !text-lg backdrop-blur-md" style={{ animationDelay: "110ms" }} onClick={() => withProfile(() => go("multiplayer"))}>
            <Users size={20} /> MULTIPLAYER
          </button>
        )}
        <div className="grid grid-cols-2 gap-2.5 short:gap-1.5">
          <button className="btn btn-glass rise !justify-start backdrop-blur-md" style={{ animationDelay: "160ms" }} onClick={() => go("garage")}>
            <Wrench size={18} /> GARAGE
          </button>
          {!SOLO_SITE && (
            <button className="btn btn-glass rise !justify-start !px-4 backdrop-blur-md" style={{ animationDelay: "210ms" }} onClick={() => go("leaderboard")}>
              <Trophy size={18} /> LEADERBOARD
            </button>
          )}
          <button className={`btn btn-glass rise !justify-start backdrop-blur-md ${SOLO_SITE ? "" : "col-span-2"}`} style={{ animationDelay: "240ms" }} onClick={() => go("controls")}>
            <Gamepad2 size={18} /> CONTROLS
          </button>
        </div>
        <p className="rise flex items-center gap-2 pt-2 text-sm font-medium text-bone/85 short:hidden drop-shadow-[0_1px_6px_rgba(20,8,24,.9)]" style={{ animationDelay: "260ms" }}>
          <Swatch carId={carId} livery={livery} /> {CARS[carId].name} at {TRACK_NAME}
        </p>
      </nav>
    </div>
  );
}
