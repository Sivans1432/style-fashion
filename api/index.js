"use strict";
const { handleHttpRequest } = require("../server");

module.exports = (req, res) => {
  handleHttpRequest(req, res);
};
