-- Preferencias de interfaz de cada cuenta (vista de actividades, etc.).
ALTER TABLE "User" ADD COLUMN "preferences" JSONB NOT NULL DEFAULT '{}';
