import homeRoutes from "./home.routes";

import { Express } from "express";

const Routes = (app: Express): void => {

  app.use(`/home`, homeRoutes);
  app.use(`/`, homeRoutes);
};

export default Routes;