import { flowHandler, host } from "../../../../utils/flow-host";

export default flowHandler(request => host.allTasks(request, "content"));
