/** Must be imported before modules that read config so test mode disables auto DB connect. */
process.env.NODE_ENV = "test";
