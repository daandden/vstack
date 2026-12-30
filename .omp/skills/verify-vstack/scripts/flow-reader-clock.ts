// Preloaded into one flow-page command, so the command records a past day through its own code.
const RealDate = Date;
const offset = RealDate.parse(process.env.FLOW_CAPTURE_TIME!) - RealDate.now();
globalThis.Date = class extends RealDate {
	constructor(...args: [] | ConstructorParameters<typeof RealDate>) {
		if (args.length) super(...args);
		else super(RealDate.now() + offset);
	}
	static override now() { return RealDate.now() + offset; }
} as DateConstructor;
