export const H5_SESSION_ENDED_EVENT = "h5_session_ended";

export type H5SessionEndedFrame = { type: typeof H5_SESSION_ENDED_EVENT };

export const H5_CONNECTION_LOST_EVENT = "h5_connection_lost";

export type H5ConnectionLostFrame = { type: typeof H5_CONNECTION_LOST_EVENT };
