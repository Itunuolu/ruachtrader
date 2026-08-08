-- Distinguish passwordless mobile workspace sessions from human password sessions.
ALTER TYPE "SessionType" ADD VALUE 'DEVICE_WORKSPACE';
