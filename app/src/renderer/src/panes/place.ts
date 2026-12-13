// Where a tab is drawn: in the middle of the window or in the side panel. Headers use it to offer moving back.
import { createContext, useContext } from "react";

export type Place = "middle" | "side";

export const PlaceContext = createContext<Place>("middle");

export const usePlace = (): Place => useContext(PlaceContext);
