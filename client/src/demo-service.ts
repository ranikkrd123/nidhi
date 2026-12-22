import axios from 'axios';
export type DemoKind='customers'|'branches'|'employees'|'groups'|'tasks';
export type DemoInput={name:string;reference:string;status:string;note:string};
export type DemoRecord=DemoInput&{id:number;kind:DemoKind;createdAt:string;updatedAt:string};
export type DemoAudit={id:number;recordId:number;kind:string;action:string;name:string;createdAt:string};
export type DemoSummary={counts:Record<DemoKind,number>;audit:DemoAudit[]};
// Client-side service is isolated from the persistence adapter.
export const demoService={
 async list(kind:DemoKind){return (await axios.get<{records:DemoRecord[]}>(`/api/demo/${kind}`)).data.records},
 async summary(){return (await axios.get<DemoSummary>('/api/demo/summary')).data},
 async create(kind:DemoKind,input:DemoInput){return (await axios.post<{record:DemoRecord}>(`/api/demo/${kind}`,input)).data.record},
 async update(kind:DemoKind,id:number,input:DemoInput){return (await axios.put<{record:DemoRecord}>(`/api/demo/${kind}/${id}`,input)).data.record},
 async remove(kind:DemoKind,id:number){await axios.delete(`/api/demo/${kind}/${id}`,{data:{}})}
};
