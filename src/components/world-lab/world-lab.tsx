import { useEffect, useMemo, useRef, useState } from "react";
import { useToolExecutionTelemetry } from "@/components/tools/tool-execution-context";
import { Archive, ArrowDown, ArrowUp, Box, Braces, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Crosshair, Download, FilePlus2, FileUp, Save, Upload } from "lucide-react";
import { StudioBack, StudioDrawer, StudioGroup, StudioHoldButton, StudioNote, StudioRail, scrollToStudioGroup, type StudioGroupId } from "./studio-shell";
import "./world-lab-studio.css";
import { createGroundTexture, createWorldLabSky, HORIZON_FAR_PLANE_METRES, SURFACE_VIEW_MAX_RANGE_METRES, type WorldLabSky } from "./sky-dome";
import * as B from "babylonjs";
import {
  blankWorldLabProject, importLegacyGameScene, newSolid, parseWorldLabProject,
  readWorldLabProjectJson, serializeWorldLabProject, solidQuantities, reviseWorldLabMaterial,
  type WorldLabEntity, type WorldLabProject,
} from "@/lib/world-lab/project";
import { deleteLocalWorldLabRun, listLocalWorldLabProjects, listLocalWorldLabRuns,
  putLocalWorldLabArchive, saveLocalWorldLabRun,
  listLocalWorldLabDrafts, saveLocalWorldLabDraft, deleteLocalWorldLabDraft,
  listLocalWorldLabScientificEvidence,deleteLocalWorldLabScientificEvidence,
  saveLocalWorldLabScientificEvidence,
  type WorldLabDraft } from "@/lib/world-lab/local-storage";
import { deriveOscillatorFromSolid } from "@/lib/world-lab/coupling";
import {mergeWorldLabCadExchange,parseWorldLabCadExchange,serializeWorldLabCadExchange} from "@/lib/world-lab/cad-interchange";
import {parseWorldLabArchive,serializeWorldLabArchive,WORLD_LAB_ARCHIVE_MAX_BYTES}
  from "@/lib/world-lab/portable-archive";
import {newScientificEvidenceRecord,parseScientificEvidenceRecord,
  type ScientificEvidenceRecord,
  type ScientificEvidenceResult} from "@/lib/world-lab/scientific-evidence";
import { deriveDropInput, runDropExperiment, sampleDrop, type DropRun } from "@/lib/world-lab/physical-motion";
import { deriveActuatorInput, runActuatorExperiment, sampleActuator, type ActuatorRun } from "@/lib/world-lab/electromechanical";
import { starterDcNetwork, solveDcNetwork, type DcNetworkResult } from "@/lib/world-lab/network";
import {addCircuitNode,addCircuitResistor,rewireCircuitPart,removeUnusedCircuitNode}
  from "@/lib/world-lab/network-graph";
import {WorldLabCircuitDiagram} from "./circuit-diagram";
import {WorldLabDigitalLogicPanel} from "./digital-logic-panel";
import {WorldLabOpticsPanel} from "./optics-panel";
import {WorldLabGravityPanel} from "./gravity-panel";
import {WorldLabElasticWavePanel} from "./elastic-wave-panel";
import {WorldLabCadPanel} from "./cad-panel";
import {WorldLabGeoreferencePanel} from "./georeference-panel";
import {WorldLabReferenceLayersPanel} from "./world-layers-panel";
import {WorldLabRadiationPanel} from "./radiation-panel";
import {WorldLabMaterialHeatPanel} from "./material-heat-panel";
import type {MaterialHeatSample,MaterialHeatRun} from "@/lib/world-lab/material-heat-transfer";
import {advanceEventSafeTime,nextEventTime,previousEventTime} from "@/lib/world-lab/timeline";
import {advanceTimeEngine,createTimeEngineState,withTimeEngineDirection,type TimeEngineDirection} from "@/lib/world-lab/time-engine";
import type {GravityConfig,GravityFrame,GravityBody,GravityRun} from "@/lib/world-lab/gravity";
import {inspectWorldLabSpatialClearance} from "@/lib/world-lab/spatial-clearance";
import {calculateStructuralBending,type StructuralBendingEvidence} from "@/lib/world-lab/structural-bending";
import {calculateObjectCollision,sampleObjectCollision,type ObjectCollisionRun} from "@/lib/world-lab/object-collision";
import {solveSphereImpact3d,sampleSphereImpact3d,type SphereImpactEvidence,type Vec3} from "@/lib/world-lab/sphere-collision-3d";
import {runMultiSphereCollisions,sampleMultiSphereCollisions,type MultiSphereRun} from "@/lib/world-lab/multi-sphere-collision";
import {createWorldLabAssembly,moveWorldLabAssembly,ungroupWorldLabAssembly,
  summarizeWorldLabAssembly} from "@/lib/world-lab/assemblies";
import {emptyWorldLabEditHistory,recordWorldLabEdit,travelWorldLabEdit,
  snapSolidPosition,measureSolidCenters} from "@/lib/world-lab/edit-history";
import { runNetworkMotorExperiment,type NetworkMotorRun } from "@/lib/world-lab/network-motor";
import {runDigitalMotorExperiment,type DigitalMotorRun} from "@/lib/world-lab/digital-motor";
import {runChemicalThermal,sampleChemicalThermal,
  type ReactionThermalInput,type ReactionThermalRun} from "@/lib/world-lab/chemical-thermal";
import { calculateHydrostatics,type HydrostaticResult } from "@/lib/world-lab/hydrostatics";
import {runFluidMotion,sampleFluidMotion,type FluidMotionRun}
  from "@/lib/world-lab/fluid-motion";
import { WorldLabFluidCutaway } from "./fluid-cutaway";
import { WorldLabVehiclePanel } from "./vehicle-panel";
import { verifyActuatorNumerics, type ActuatorNumericalAudit } from "@/lib/world-lab/actuator-verification";
import { buildScientificTimeTrace } from "@/lib/world-lab/time-trace";
import { inspectionEntityVisible,inspectionPlane,inspectionRenderPosition,inspectionTargetIds,
  createInspectionViewHistory,commitInspectionViewHistory,travelInspectionViewHistory,
  type InspectionViewState,type InspectionMode,type InspectionAxis } from "@/lib/world-lab/inspection";
import { WorldLabInspectionPanel } from "./inspection-panel";
import { WorldLabMotorInternalsPanel } from "./motor-internals-panel";
import { WorldLabTimeController } from "./time-controller";
import { createComputedFieldLayers,type FieldVectorPlane } from "@/lib/world-lab/field-layer";
import { WorldLabFieldPanel,WorldLabFieldOverlay } from "./field-panel";
import { illustrativeLayerForDepth, observerTravelMetres, OBSERVER_BOUNDS_METRES,
  observerAdaptiveStepMetres,observerClippingPlanes,observerRangeMetres } from "@/lib/world-lab/observer";
import {
  DEMO_DURATION_SECONDS, runExperiment, sampleRun, validateNovelMaterial,
  HEAT_CELLS, type AssumedMassSource, type DampedOscillator, type HeatRod, type LabRun, type ModelInput, type RCCircuit,
} from "@/lib/world-lab/model";

type RemoteWorldLabJob=Readonly<{
  id:string;status:"queued"|"running"|"succeeded"|"failed"|"cancelled";
  projectId:string;projectRevision:number;kind:string;
  result:unknown|null;errorCode:string|null;
}>;
type RemoteJobReply=Readonly<{
  ok?:boolean;code?:string;error?:string;job?:RemoteWorldLabJob;
  jobs?:RemoteWorldLabJob[];
}>;
const remoteJobsEnabled=import.meta.env.VITE_WORLD_LAB_JOBS_ENABLED==="true";
const cloudBackupsEnabled=import.meta.env.VITE_WORLD_LAB_PROJECT_SYNC_ENABLED==="true";
type WorldLabCloudSummary=Readonly<{
  projectId:string;title:string;projectRevision:number;
  serverRevision:number;updatedAt:string;
}>;
type WorldLabCloudVersion=Readonly<{
  projectId:string;title:string;projectRevision:number;
  serverRevision:number;createdAt:string;
}>;
type WorldLabCloudScience=Readonly<{
  id:string;projectId:string;kind:"newton-gravity"|"material-heat";
  projectRevision:number;createdAt:string;uploadedAt:string;
}>;
type WorldLabCloudReply=Readonly<{
  ok?:boolean;code?:string;error?:string;
  backup?:WorldLabCloudSummary;backups?:WorldLabCloudSummary[];
  version?:WorldLabCloudVersion;versions?:WorldLabCloudVersion[];
  project?:unknown;
  evidence?:WorldLabCloudScience[]|ScientificEvidenceRecord;
  id?:string;
}>;
type SceneHandles = {
  engine: B.Engine;
  scene: B.Scene;
  camera: B.UniversalCamera;
  device: B.Mesh;
  circuit: B.Mesh;
  deviceMaterial: B.StandardMaterial;
  circuitMaterial: B.StandardMaterial;
  addedShapes: Map<string, B.Mesh>;
  heatSegments: B.Mesh[];
  groundMaterial: B.StandardMaterial;
  strataMaterials: B.StandardMaterial[];
  sky: WorldLabSky;
};
const STORAGE_KEY = "env-world-lab-reference-v1";
const defaultMechanical: DampedOscillator = {
  kind: "damped-oscillator", massKg: 1, springNPerM: 4,
  dampingNsPerM: 0.5, initialDisplacementM: 0.5, initialVelocityMPerS: 0,
};
const defaultCircuit: RCCircuit = {
  kind: "rc-circuit", resistanceOhm: 1000,
  capacitanceF: 0.001, supplyVoltageV: 10, initialVoltageV: 0,
};
const defaultHeat: HeatRod = {
  kind: "heat-rod", thermalDiffusivityM2PerS: 0.02, lengthMeters: 2,
  ambientTemperatureK: 293.15, centerTemperatureK: 373.15,
};
function metric(value: number | undefined, unit: string): string {
  return value === undefined ? "Not calculated" : value.toPrecision(5) + " " + unit;
}

function downloadJson(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export default function WorldLab() {
  const telemetry = useToolExecutionTelemetry();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<SceneHandles | null>(null);
  const opticalLinesRef=useRef<B.LinesMesh[]>([]);
  const lastFrame = useRef<number | null>(null);
  const restoreRunsEpoch = useRef(0);
  const [graphicsError, setGraphicsError] = useState("");
  const [modelKind, setModelKind] = useState<ModelInput["kind"]>("damped-oscillator");
  const [mechanical, setMechanical] = useState(defaultMechanical);
  const [circuit, setCircuit] = useState(defaultCircuit);
  const [heat, setHeat] = useState(defaultHeat);
  const [runs, setRuns] = useState<LabRun[]>([]);
  const [scientificEvidence,setScientificEvidence]=useState<ScientificEvidenceRecord[]>([]);
  const [runId, setRunId] = useState("");
  const [comparisonRunId, setComparisonRunId] = useState("");
  const [dirty, setDirty] = useState(false);
  const [timeSeconds, setTimeSeconds] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [playbackDirection,setPlaybackDirection]=useState<TimeEngineDirection>("forward");
  const [timezoneDisplay,setTimezoneDisplay]=useState("Africa/Lagos");
  const [playing, setPlaying] = useState(false);
  const [seeInside, setSeeInside] = useState(false);
  const [fieldLayerId,setFieldLayerId]=useState("");
  const [fieldOverlayEnabled,setFieldOverlayEnabled]=useState(false);
  const [fieldVectorPlane,setFieldVectorPlane]=useState<FieldVectorPlane>("xy");
  const [fieldVectorSliceIndex,setFieldVectorSliceIndex]=useState(0);
  const [fieldTensorComponent,setFieldTensorComponent]=useState(0);
  const [showInspectionLabels,setShowInspectionLabels]=useState(true);
  const [inspectionUiHidden,setInspectionUiHidden]=useState(false);
  const [inspectionMode,setInspectionMode]=useState<InspectionMode>("normal");
  const [cutawayAxis,setCutawayAxis]=useState<InspectionAxis>("x");
  const [cutawayNormal,setCutawayNormal]=useState<readonly [number,number,number]>([1,0,0]);
  const [cutawayFraction,setCutawayFraction]=useState(0);
  const [explosionDistanceM,setExplosionDistanceM]=useState(1);
  const [observerDepth, setObserverDepth] = useState(0);
  const [observerRange,setObserverRange]=useState(8);
  const cameraRestoredProject=useRef("");
  const visualSettings = useRef({ seeInside: false, opacity: 55,mode:"normal" as InspectionMode,axis:"x" as InspectionAxis,normal:[1,0,0] as readonly [number,number,number],cutawayFraction:0,explosionDistanceM:1,selectedEntityId:"" });
  const [opacity, setOpacity] = useState(55);
  const inspectionHistory=useRef(createInspectionViewHistory({
    mode:"normal",opacity:55,axis:"x",normal:[1,0,0],cutawayFraction:0,explosionDistanceM:1,
  }));
  const [inspectionHistoryRevision,setInspectionHistoryRevision]=useState(0);
  function applyInspectionViewState(view:InspectionViewState){
    setInspectionMode(view.mode);setOpacity(view.opacity);setCutawayAxis(view.axis);
    setCutawayNormal(view.normal??(view.axis==="x"?[1,0,0]:view.axis==="y"?[0,1,0]:[0,0,1]));
    setCutawayFraction(view.cutawayFraction);setExplosionDistanceM(view.explosionDistanceM);
    setSeeInside(["transparent","xray","cutaway"].includes(view.mode));
  }
  function updateInspectionView(patch:Partial<InspectionViewState>){
    const current=inspectionHistory.current;
    const next=commitInspectionViewHistory(current,{...current.present,...patch});
    if(next===current)return;
    inspectionHistory.current=next;applyInspectionViewState(next.present);
    setInspectionHistoryRevision(value=>value+1);
  }
  function travelInspectionView(direction:"undo"|"redo"){
    const current=inspectionHistory.current;
    const next=travelInspectionViewHistory(current,direction);
    if(next===current)return;
    inspectionHistory.current=next;applyInspectionViewState(next.present);
    setInspectionHistoryRevision(value=>value+1);
  }
  const [project, setProjectState] = useState<WorldLabProject | null>(null);
  const projectForEdits=useRef<WorldLabProject|null>(null);
  const editHistory=useRef(emptyWorldLabEditHistory());
  const [editEpoch,setEditEpoch]=useState(0);
  const [gridStep,setGridStep]=useState(0.5);
  const [measureTargetId,setMeasureTargetId]=useState("");
  const [assemblyName,setAssemblyName]=useState("My invention");
  const [assemblySecondId,setAssemblySecondId]=useState("");
  const [assemblyStep,setAssemblyStep]=useState(0.5);
  function setProject(value:WorldLabProject|null|
    ((current:WorldLabProject|null)=>WorldLabProject|null)){
    const next=typeof value==="function"?value(projectForEdits.current):value;
    projectForEdits.current=next;setProjectState(next);
  }
  function clearEditHistory(){
    editHistory.current=emptyWorldLabEditHistory();
    setEditEpoch(x=>x+1);
  }
  const [savedProjects, setSavedProjects] = useState<WorldLabProject[]>([]);
  const [cloudBackups,setCloudBackups]=useState<WorldLabCloudSummary[]>([]);
  const [cloudRevisionTokens,setCloudRevisionTokens]=useState<Record<string,number>>({});
  const [cloudHistoryFor,setCloudHistoryFor]=useState<string|null>(null);
  const [cloudVersions,setCloudVersions]=useState<Record<string,WorldLabCloudVersion[]>>({});
  const [cloudScienceFor,setCloudScienceFor]=useState<string|null>(null);
  const [cloudScience,setCloudScience]=useState<Record<string,WorldLabCloudScience[]>>({});
  const [cloudBusy,setCloudBusy]=useState(false);
  const [cloudStatus,setCloudStatus]=useState("");
  const [cloudError,setCloudError]=useState("");
  const [remoteKind,setRemoteKind]=useState<"hydrostatics"|"dc-network"|"wired-motor"|"chemical-thermal"|"multi-sphere"|"exhaustive-logic"|"chemical-sweep"|"structural-sweep"|"newton-gravity">("hydrostatics");
  const [remoteJob,setRemoteJob]=useState<RemoteWorldLabJob|null>(null);
  const [remoteHistory,setRemoteHistory]=useState<RemoteWorldLabJob[]>([]);
  const [remoteHistoryBusy,setRemoteHistoryBusy]=useState(false);
  const [remoteError,setRemoteError]=useState("");
  const [remoteBusy,setRemoteBusy]=useState(false);
  const [savedRevision, setSavedRevision] = useState<number | null>(null);
  const [workspaceDirty, setWorkspaceDirty] = useState(false);
  const [recoveryDrafts,setRecoveryDrafts]=useState<WorldLabDraft[]>([]);
  const [recoveryStatus,setRecoveryStatus]=useState("");
  const [selectedEntityId, setSelectedEntityId] = useState("");
  visualSettings.current = { seeInside,opacity,mode:inspectionMode,axis:cutawayAxis,normal:cutawayNormal,cutawayFraction,explosionDistanceM,selectedEntityId };
  const [fluidRun,setFluidRun]=useState<HydrostaticResult|null>(null);
  const [chemicalInput,setChemicalInput]=useState<ReactionThermalInput>({
    initialReactantMol:1,initialTemperatureK:300,ambientTemperatureK:300,
    preExponentialPerS:0.5,activationEnergyJPerMol:10000,
    reactionHeatReleasedJPerMol:50000,heatCapacityJPerK:500,
    coolingConductanceWPerK:5,externalHeatingW:0,durationSeconds:6,
  });
  const [chemicalRun,setChemicalRun]=useState<ReactionThermalRun|null>(null);
  const [chemicalTime,setChemicalTime]=useState(0);
  const [chemicalPlaying,setChemicalPlaying]=useState(false);
  const [fluidDensity,setFluidDensity]=useState(1000);
  const [fluidDepth,setFluidDepth]=useState(0.5);
  const [fluidMotionRun,setFluidMotionRun]=useState<FluidMotionRun|null>(null);
  const [fluidMotionTime,setFluidMotionTime]=useState(0);
  const [fluidMotionPlaying,setFluidMotionPlaying]=useState(false);
  const [fluidMotionRate,setFluidMotionRate]=useState(1);
  const [fluidSurfaceHeight,setFluidSurfaceHeight]=useState(1);
  const [fluidDrag,setFluidDrag]=useState(200);
  const [dropRun, setDropRun] = useState<DropRun | null>(null);
  const [dropTime, setDropTime] = useState(0);
  const [dropPlaying, setDropPlaying] = useState(false);
  const [dropHeight, setDropHeight] = useState(5);
  const [dropBounce, setDropBounce] = useState(0.3);
  const [dropPlaybackRate, setDropPlaybackRate] = useState(1);
  const [dcRun,setDcRun]=useState<DcNetworkResult|null>(null);
  const [wiredMotorRun,setWiredMotorRun]=useState<NetworkMotorRun|null>(null);
  const [digitalMotorRun,setDigitalMotorRun]=useState<DigitalMotorRun|null>(null);
  const [newCircuitNodeLabel,setNewCircuitNodeLabel]=useState("");
  const [wirePositive,setWirePositive]=useState("supply");
  const [wireNegative,setWireNegative]=useState("ground");
  const [wireResistance,setWireResistance]=useState(200);
  const [inventedDeviceName,setInventedDeviceName]=useState("");
  const [inventedDeviceAssumption,setInventedDeviceAssumption]=useState("");
  const [inventedDeviceResistance,setInventedDeviceResistance]=useState("");
  const [actuatorRun, setActuatorRun] = useState<ActuatorRun | null>(null);
  const [actuatorAudit, setActuatorAudit] = useState<ActuatorNumericalAudit | null>(null);
  const [actuatorTime, setActuatorTime] = useState(0);
  const [actuatorPlaying, setActuatorPlaying] = useState(false);
  const [actuatorRate, setActuatorRate] = useState(1);
  const [actuatorVoltage, setActuatorVoltage] = useState(24);
  const [actuatorConstant, setActuatorConstant] = useState(8);
  const [actuatorHeatEnabled,setActuatorHeatEnabled] = useState(false);
  const [coilHeatCapacity,setCoilHeatCapacity] = useState(80);
  const [coilCooling,setCoilCooling] = useState(0.3);
  const [actuatorPowerOffAt,setActuatorPowerOffAt] = useState<number|null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const cadImportInput=useRef<HTMLInputElement>(null);
  const studioRef=useRef<HTMLDivElement>(null);
  const [studioPanel,setStudioPanel]=useState<StudioGroupId|null>(null);
  const [lookState,setLookState]=useState({heading:0,pitch:0});
  useEffect(()=>{if(studioPanel)scrollToStudioGroup(studioRef.current,studioPanel);},[studioPanel]);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const shapeCount = project?.entities.length ?? 0;
  const [materialName, setMaterialName] = useState("");
  const [editingMaterialId,setEditingMaterialId]=useState<string|null>(null);
  const [density, setDensity] = useState("");
  const [youngModulus, setYoungModulus] = useState("");
  const [thermalConductivity,setThermalConductivity]=useState("");
  const [specificHeat,setSpecificHeat]=useState("");
  const [beamLoadN,setBeamLoadN]=useState(1000);
  const [beamRun,setBeamRun]=useState<StructuralBendingEvidence|null>(null);
  const [collisionOtherId,setCollisionOtherId]=useState("");
  const [collisionLeftSpeed,setCollisionLeftSpeed]=useState(2);
  const [collisionRightSpeed,setCollisionRightSpeed]=useState(0);
  const [collisionRestitution,setCollisionRestitution]=useState(0.5);
  const [collisionRun,setCollisionRun]=useState<ObjectCollisionRun|null>(null);
  const [collisionTime,setCollisionTime]=useState(0);
  const [collisionPlaying,setCollisionPlaying]=useState(false);
  const [collisionPlaybackRate,setCollisionPlaybackRate]=useState(1);
  const [sphereOtherId,setSphereOtherId]=useState("");
  const [sphereFirstVelocity,setSphereFirstVelocity]=useState<Vec3>([2,0,0]);
  const [sphereSecondVelocity,setSphereSecondVelocity]=useState<Vec3>([0,0,0]);
  const [sphereRestitution,setSphereRestitution]=useState(0.65);
  const [sphereRun,setSphereRun]=useState<SphereImpactEvidence|null>(null);
  const [sphereTime,setSphereTime]=useState(0);
  const [spherePlaying,setSpherePlaying]=useState(false);
  const [spherePlaybackRate,setSpherePlaybackRate]=useState(1);
  const [groupVelocities,setGroupVelocities]=useState<Record<string,Vec3>>({});
  const [groupRestitution,setGroupRestitution]=useState(1);
  const [groupRun,setGroupRun]=useState<MultiSphereRun|null>(null);
  const [groupTime,setGroupTime]=useState(0);
  const [groupPlaying,setGroupPlaying]=useState(false);
  const [groupRate,setGroupRate]=useState(1);
  const materials = project?.materials ?? [];
  const selectedEntity = project?.entities.find(entity => entity.id === selectedEntityId) ?? null;
  const selectedMaterial = materials.find(material => material.id === selectedEntity?.materialId);
  const groupSpheres=project?.entities.filter(e=>e.shape==="sphere")??[];
  const activeGroupRun=groupRun&&project?.id===groupRun.projectId&&
    project?.revision===groupRun.projectRevision&&
    groupRun.initial.every(o=>groupSpheres.some(s=>s.id===o.entityId))?groupRun:null;
  const groupSample=activeGroupRun?sampleMultiSphereCollisions(activeGroupRun,
    Math.min(groupTime,activeGroupRun.durationSeconds)):null;
  const collisionPartner=project?.entities.find(e=>e.id===collisionOtherId);
  const sphereOther=project?.entities.find(e=>e.id===sphereOtherId);
  const selectedSphereRun=sphereRun&&project?.id===sphereRun.projectId&&
    project.revision===sphereRun.projectRevision&&
    project.entities.some(e=>e.id===sphereRun.firstEntityId)&&
    project.entities.some(e=>e.id===sphereRun.secondEntityId)?sphereRun:null;
  const sphereSample=selectedSphereRun?
    sampleSphereImpact3d(selectedSphereRun,Math.min(sphereTime,selectedSphereRun.durationSeconds)):null;
  const selectedCollision=collisionRun &&project?.id===collisionRun.projectId &&
    project?.revision===collisionRun.projectRevision &&
    project.entities.some(e=>e.id===collisionRun.leftEntityId) &&
    project.entities.some(e=>e.id===collisionRun.rightEntityId) ?collisionRun:null;
  const collisionSample=selectedCollision?
    sampleObjectCollision(selectedCollision,Math.min(collisionTime,selectedCollision.durationSeconds)):null;
  const selectedQuantities = selectedEntity ? solidQuantities(selectedEntity, selectedMaterial) : null;
  const chemicalSample=chemicalRun?sampleChemicalThermal(chemicalRun,chemicalTime):null;
  const measurementTarget=project?.entities.find(e=>e.id===measureTargetId)??null;
  const measurement=selectedEntity&&measurementTarget&&selectedEntity.id!==measurementTarget.id
    ?measureSolidCenters(selectedEntity,measurementTarget):null;
  const spatialClearance=measurement&&selectedEntity&&measurementTarget
    ?inspectWorldLabSpatialClearance(selectedEntity,measurementTarget):null;
  const canUndo=editHistory.current.past.length>0,canRedo=editHistory.current.future.length>0;
  void editEpoch;void inspectionHistoryRevision;
  const selectedDrop = dropRun && selectedEntity?.id === dropRun.source.entityId
    && project?.id === dropRun.source.projectId
    && project?.revision === dropRun.source.projectRevision ? dropRun : null;
  const dropSample = selectedDrop ? sampleDrop(selectedDrop, Math.min(dropTime, selectedDrop.input.durationSeconds)) : null;
  const selectedFluidMotion=fluidMotionRun &&
    fluidMotionRun.source.projectId===project?.id &&
    fluidMotionRun.source.projectRevision===project?.revision &&
    fluidMotionRun.source.entityId===selectedEntity?.id ?fluidMotionRun:null;
  const fluidMotionSample=selectedFluidMotion
    ?sampleFluidMotion(selectedFluidMotion,fluidMotionTime):null;
  const selectedActuator = actuatorRun && selectedEntity?.id === actuatorRun.source.entityId
    && project?.id === actuatorRun.source.projectId
    && project?.revision === actuatorRun.source.projectRevision ? actuatorRun : null;
  const actuatorSample = selectedActuator
    ? sampleActuator(selectedActuator, Math.min(actuatorTime, selectedActuator.input.durationSeconds)) : null;
  const [message, setMessage] = useState("Choose an experiment and press Start to calculate a real reference trajectory.");
  const [error, setError] = useState("");
  const currentRun = useMemo(() => runs.find((run) => run.id === runId) ?? null, [runs, runId]);
  const fieldLayers=useMemo(()=>{
    if(!currentRun)return [];
    try{return createComputedFieldLayers(currentRun);}catch{return [];}
  },[currentRun]);
  const activeFieldLayer=fieldLayers.find(x=>x.id===fieldLayerId)??fieldLayers[0]??null;
  const sample = currentRun ? sampleRun(currentRun, timeSeconds) : null;
  const trace = useMemo(() => currentRun ? buildScientificTimeTrace(currentRun) : null, [currentRun]);
  const compatibleRuns = runs.filter(run => currentRun &&
    run.id !== currentRun.id &&
    run.modelId === currentRun.modelId &&
    run.time.simulatedDurationSeconds === currentRun.time.simulatedDurationSeconds);
  const comparisonRun = compatibleRuns.find(run => run.id === comparisonRunId) ?? null;
  const comparisonSample = comparisonRun ? sampleRun(comparisonRun,
    Math.min(timeSeconds, comparisonRun.time.simulatedDurationSeconds)) : null;
  const currentTraceValue = trace && sample ? sample[trace.metric] : null;
  const comparisonTraceValue = trace && comparisonSample ? comparisonSample[trace.metric] : null;
  const comparedDifference = typeof currentTraceValue === "number" &&
    typeof comparisonTraceValue === "number" ? currentTraceValue - comparisonTraceValue : null;

  useEffect(() => {
    try {
      const json = window.localStorage.getItem(STORAGE_KEY);
      if (!json) return;
      const saved: unknown = JSON.parse(json);
      if (!saved || typeof saved !== "object") return;
      const record = saved as Record<string, unknown>;
      if (record.format !== "env-world-lab-local" || record.version !== 1) return;
      if (record.modelKind === "rc-circuit" || record.modelKind === "damped-oscillator" || record.modelKind === "heat-rod") setModelKind(record.modelKind);
      if (record.mechanical && typeof record.mechanical === "object") {
        const x = record.mechanical as Partial<DampedOscillator>;
        if (x.kind === "damped-oscillator" && Object.values(x).every((v) => typeof v === "string" || Number.isFinite(v))) {
          setMechanical({ ...defaultMechanical, ...x });
        }
      }
      if (record.circuit && typeof record.circuit === "object") {
        const x = record.circuit as Partial<RCCircuit>;
        if (x.kind === "rc-circuit" && Object.values(x).every((v) => typeof v === "string" || Number.isFinite(v))) {
          setCircuit({ ...defaultCircuit, ...x });
        }
      }
      if (record.heat && typeof record.heat === "object") {
        const proposed = record.heat as Partial<HeatRod>;
        if (proposed.kind === "heat-rod" &&
          [proposed.thermalDiffusivityM2PerS, proposed.lengthMeters,
           proposed.ambientTemperatureK, proposed.centerTemperatureK].every(v=>typeof v==="number" && Number.isFinite(v))) {
          setHeat({...defaultHeat,...proposed});
        }
      }
      // Legacy shapeCount is migrated only if no structured project already exists.
    } catch {
      setMessage("The old local workspace was unreadable; a fresh workspace opened without overwriting it.");
    }
  }, []);

  useEffect(() => {
    let active=true;
    void listLocalWorldLabDrafts().then(items=>{
      if(active)setRecoveryDrafts(items);
    }).catch(()=>{
      if(active)setRecoveryStatus("Recovery history is unavailable; export your project regularly.");
    });
    return ()=>{active=false;};
  }, []);

  useEffect(()=>{
    if(!project||!workspaceDirty)return;
    const snapshot=project;
    const snapshotRuns=runs;
    const snapshotScience=scientificEvidence;
    const timeout=window.setTimeout(()=>{
      void saveLocalWorldLabDraft(
        snapshot,savedRevision,snapshotRuns,snapshotScience).then(record=>{
        setRecoveryDrafts(items=>[record,...items.filter(x=>x.id!==record.id)]
          .sort((a,b)=>b.savedAt.localeCompare(a.savedAt)));
        setRecoveryStatus("Uncommitted invention and experiment history cached on this device.");
      }).catch(error=>setRecoveryStatus(error instanceof Error?error.message:
        "Recovery cache unavailable; export your invention before closing."));
    },700);
    return ()=>window.clearTimeout(timeout);
  },[project,workspaceDirty,savedRevision,runs,scientificEvidence]);

  useEffect(() => {
    let active = true;
    void listLocalWorldLabProjects().then(items => {
      if (!active) return;
      setSavedProjects(items);
      const latest = [...items].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0];
      if (latest) {
        setProject(latest);
        setSavedRevision(latest.revision);
        restoreRunsForProject(latest.id);
        setMessage("Opened the most recently saved local World Lab project.");
      } else {
        const fresh = blankWorldLabProject(crypto.randomUUID(), new Date().toISOString());
        try {
          const old = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") as {shapeCount?:unknown};
          const count = typeof old.shapeCount === "number" && Number.isInteger(old.shapeCount)
            ? Math.min(Math.max(old.shapeCount,0),20) : 0;
          for (let i = 0; i < count; i++) fresh.entities.push(newSolid(crypto.randomUUID(), "box", i));
          if (count) setMessage("Restored your older visual shapes as a new portable local project.");
        } catch { /* Invalid legacy browser data must not prevent a new project. */ }
        setProject(fresh);
      }
    }).catch(() => {
      if (!active) return;
      setProject(blankWorldLabProject(crypto.randomUUID(), new Date().toISOString()));
      setMessage("Browser project storage is unavailable. You can still export a portable project JSON backup.");
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let engine: B.Engine | undefined;
    let scene: B.Scene | undefined;
    let observer: ResizeObserver | undefined;
    let observerNavigationCleanup: (() => void) | undefined;
    try {
      if (!B.Engine.isSupported()) throw new Error("3D graphics are not supported on this device.");
      engine = new B.Engine(canvas, true, { stencil: true, preserveDrawingBuffer: false }, true);
      scene = new B.Scene(engine);
      scene.clearColor = new B.Color4(0.7, 0.83, 0.95, 1);
      const camera = new B.UniversalCamera("observer-eye-level", new B.Vector3(0, 1.65, -8), scene);
      camera.setTarget(new B.Vector3(0, 1.2, 0));
      const loadedView=projectForEdits.current;
      if(loadedView){camera.position.copyFromFloats(...loadedView.camera.positionMeters);camera.setTarget(new B.Vector3(...loadedView.camera.lookingAtMeters));cameraRestoredProject.current=loadedView.id;}
      camera.minZ = 0.03;
      camera.maxZ = HORIZON_FAR_PLANE_METRES;
      camera.speed = 0.3;
      camera.angularSensibility = 1400;
      camera.keysUp = [87, 38];
      camera.keysDown = [83, 40];
      camera.keysLeft = [65, 37];
      camera.keysRight = [68, 39];
      camera.attachControl(canvas, true);
      const cameraRange=()=>observerRangeMetres(
        [camera.position.x,camera.position.y,camera.position.z],
        [camera.getTarget().x,camera.getTarget().y,camera.getTarget().z]);
      const wheelTravel = (event: WheelEvent) => {
        event.preventDefault();
        const distance = observerTravelMetres(event.deltaY, "wheel",cameraRange());
        const candidate = camera.position.add(camera.getForwardRay().direction.scale(distance));
        if (candidate.length() <= OBSERVER_BOUNDS_METRES.maxRadius && candidate.y >= OBSERVER_BOUNDS_METRES.minHeight)
          camera.position.copyFrom(candidate);
      };
      const touches = new Map<number, { x: number; y: number }>();
      let pinchDistance = 0;
      const onTouchDown = (event: PointerEvent) => {
        if (event.pointerType === "touch") touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      };
      const onTouchMove = (event: PointerEvent) => {
        if (event.pointerType !== "touch" || !touches.has(event.pointerId)) return;
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (touches.size !== 2) { pinchDistance = 0; return; }
        const [a, b] = [...touches.values()];
        const distance = Math.hypot(a.x-b.x, a.y-b.y);
        if (pinchDistance > 0) {
          const travel = observerTravelMetres(distance - pinchDistance, "pinch",cameraRange());
          const candidate = camera.position.add(camera.getForwardRay().direction.scale(travel));
          if (candidate.length() <= OBSERVER_BOUNDS_METRES.maxRadius && candidate.y >= OBSERVER_BOUNDS_METRES.minHeight)
            camera.position.copyFrom(candidate);
        }
        pinchDistance = distance;
      };
      const onTouchEnd = (event: PointerEvent) => { touches.delete(event.pointerId); pinchDistance = 0; };
      canvas.addEventListener("wheel", wheelTravel, { passive: false });
      canvas.addEventListener("pointerdown", onTouchDown);
      canvas.addEventListener("pointermove", onTouchMove);
      canvas.addEventListener("pointerup", onTouchEnd);
      canvas.addEventListener("pointercancel", onTouchEnd);
      const onObserverKey = (event: KeyboardEvent) => {
        // Accessible alternative to pointing down and pinching. No scene change.
        if (event.key !== "PageDown" && event.key !== "PageUp") return;
        event.preventDefault();
        const step=observerAdaptiveStepMetres(cameraRange());
        const nextY = camera.position.y + (event.key === "PageDown" ? -step : step);
        if (nextY >= OBSERVER_BOUNDS_METRES.minHeight && Math.hypot(camera.position.x, nextY, camera.position.z) <= OBSERVER_BOUNDS_METRES.maxRadius)
          camera.position.y = nextY;
      };
      canvas.addEventListener("keydown", onObserverKey);
      const ambient = new B.HemisphericLight("daylight", new B.Vector3(0, 1, 0), scene);
      ambient.intensity = 0.85;
      const sunlight = new B.DirectionalLight("sunlight", new B.Vector3(-0.4, -1, 0.6), scene);
      sunlight.intensity = 0.55;
      const sky = createWorldLabSky(scene, ambient, sunlight);
      sky.update(new Date());
      const ground = B.MeshBuilder.CreateGround("representative-ground", { width: 100000, height: 100000 }, scene);
      const groundMaterial = new B.StandardMaterial("ground", scene);
      groundMaterial.diffuseColor = B.Color3.White();
      groundMaterial.diffuseTexture = createGroundTexture(scene, 100000);
      groundMaterial.specularColor = B.Color3.Black();
      groundMaterial.zOffset = -4;
      ground.material = groundMaterial;
      ground.isPickable = false;
      // These large, layered volumes are intentionally illustrative, NOT site measurements.
      const strataMaterials: B.StandardMaterial[] = [];
      for (const layer of [
        { center: -2.5, height: 5, width: 2000, color: "#75583C" },
        { center: -52.5, height: 95, width: 10000, color: "#A1855F" },
        { center: -550, height: 900, width: 40000, color: "#72767C" },
        { center: -5500, height: 9000, width: 100000, color: "#535B68" },
        { center: -15000, height: 10000, width: 150000, color: "#46515C" },
        { center: -25000, height: 10000, width: 200000, color: "#343D47" },
      ]) {
        const rock = B.MeshBuilder.CreateBox("illustrative-earth-layer", { width: layer.width, height: layer.height, depth: layer.width }, scene);
        rock.position.y = layer.center;
        rock.isPickable = false;
        const material = new B.StandardMaterial("illustrative-rock", scene);
        material.diffuseColor = B.Color3.FromHexString(layer.color);
        material.specularColor = B.Color3.Black();
        material.alpha = 0.65;
        rock.material = material;
        strataMaterials.push(material);
      }
      const device = B.MeshBuilder.CreateSphere("mechanical-demonstrator", { diameter: 0.85, segments: 24 }, scene);
      device.position = new B.Vector3(0.5, 1, 0);
      const deviceMaterial = new B.StandardMaterial("mechanical", scene);
      deviceMaterial.diffuseColor = B.Color3.FromHexString("#F2B877");
      device.material = deviceMaterial;
      const circuit = B.MeshBuilder.CreateBox("electrical-demonstrator", { size: 1 }, scene);
      circuit.position = new B.Vector3(0, 0.8, 0);
      const circuitMaterial = new B.StandardMaterial("electrical", scene);
      circuitMaterial.diffuseColor = B.Color3.FromHexString("#65B7CD");
      circuit.material = circuitMaterial;
      circuit.setEnabled(false);
      const heatSegments: B.Mesh[] = [];
      for(let i=0;i<HEAT_CELLS;i++){
        const segment=B.MeshBuilder.CreateBox("heat-cell-"+i,{width:0.115,height:0.36,depth:0.5},scene);
        segment.position.set((i-(HEAT_CELLS-1)/2)*0.116,1.05,0);
        const material=new B.StandardMaterial("heat-legend-cell-"+i,scene);
        material.diffuseColor=B.Color3.FromHexString("#3B528B");
        segment.material=material;
        segment.setEnabled(false);
        heatSegments.push(segment);
      }
      let lastDepthLabelAt = 0;
      let lastSkyAt = 0;
      engine.runRenderLoop(() => {
        // Reveal layers automatically when the observer enters the ground.
        // See Inside is an optional view aid, not a navigation gate.
        const depth = Math.max(0, -camera.position.y);
        const inspection = visualSettings.current;
        const plane=projectForEdits.current?inspectionPlane(projectForEdits.current,{
          mode:inspection.mode,opacity:inspection.opacity,axis:inspection.axis,normal:inspection.normal,
          cutawayFraction:inspection.cutawayFraction,explosionDistanceM:inspection.explosionDistanceM,
          selectedEntityId:inspection.selectedEntityId,
        }):null;
        groundMaterial.alpha = depth > 0 || camera.position.y < 0.75
          ? 0.12 : inspection.seeInside ? inspection.opacity / 100 : 1;
        for (const material of strataMaterials)
          material.alpha = depth > 0 ? 0.17 : inspection.seeInside ? inspection.opacity / 100 : 0.72;
        const now = performance.now();
        if (now - lastDepthLabelAt > 350) {
          lastDepthLabelAt = now;
          setObserverDepth(old => Math.abs(old - depth) > Math.max(0.02,depth*0.001) ? depth : old);
          const range=cameraRange();
          setObserverRange(old=>Math.abs(old-range)>Math.max(0.02,old*0.01)?range:old);
          const headingDegrees=((camera.rotation.y*180/Math.PI)%360+360)%360,pitchDegrees=camera.rotation.x*180/Math.PI;
          setLookState(old=>Math.abs(old.heading-headingDegrees)>0.5||Math.abs(old.pitch-pitchDegrees)>0.5?{heading:headingDegrees,pitch:pitchDegrees}:old);
          const clipping=observerClippingPlanes(range);
          camera.minZ=clipping.minZ;
          camera.maxZ=range<=SURFACE_VIEW_MAX_RANGE_METRES?Math.max(clipping.maxZ,HORIZON_FAR_PLANE_METRES):clipping.maxZ;
          sky.setObserver(range,depth);
          if(now-lastSkyAt>5000){lastSkyAt=now;sky.update(new Date());}
          camera.speed=Math.max(0.05,Math.min(400,observerAdaptiveStepMetres(range)*0.15));
        }
        scene?.render();
      });
      observer = new ResizeObserver(() => engine?.resize());
      observer.observe(canvas);
      scene.onPointerObservable.add(info => {
        if (info.type !== B.PointerEventTypes.POINTERDOWN) return;
        const id = info.pickInfo?.pickedMesh?.metadata?.worldLabEntityId;
        if (typeof id === "string") setSelectedEntityId(id);
      });
      sceneRef.current = { engine, scene, camera, device, circuit, deviceMaterial, circuitMaterial, addedShapes: new Map(), heatSegments, groundMaterial, strataMaterials, sky };
      // Callback-scoped cleanup also covers graphics initialization failures.
      observerNavigationCleanup = () => {
        canvas.removeEventListener("wheel", wheelTravel);
        canvas.removeEventListener("pointerdown", onTouchDown);
        canvas.removeEventListener("pointermove", onTouchMove);
        canvas.removeEventListener("pointerup", onTouchEnd);
        canvas.removeEventListener("pointercancel", onTouchEnd);
        canvas.removeEventListener("keydown", onObserverKey);
        touches.clear();
      };
    } catch (cause) {
      setGraphicsError(cause instanceof Error ? cause.message : "The 3D view could not be opened.");
      observer?.disconnect();
      observerNavigationCleanup?.();
      scene?.dispose();
      engine?.dispose();
    }
    return () => {
      observer?.disconnect();
      observerNavigationCleanup?.();
      sceneRef.current?.sky.dispose();
      sceneRef.current = null;
      scene?.dispose();
      engine?.dispose();
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const hasRun = !!currentRun;
    const mechanicalVisible = hasRun && modelKind === "damped-oscillator";
    scene.device.setEnabled(mechanicalVisible);
    scene.circuit.setEnabled(hasRun && modelKind === "rc-circuit");
    const heatVisible = hasRun && modelKind === "heat-rod";
    const profile = sample?.temperaturesK;
    const sourceHeat = currentRun?.inputs.kind === "heat-rod" ? currentRun.inputs : heat;
    const lower=Math.min(sourceHeat.ambientTemperatureK,sourceHeat.centerTemperatureK);
    const upper=Math.max(sourceHeat.ambientTemperatureK,sourceHeat.centerTemperatureK);
    scene.heatSegments.forEach((segment,i)=>{
      segment.setEnabled(heatVisible);
      const temperature=profile?.[i] ?? (i===Math.floor(HEAT_CELLS/2)?heat.centerTemperatureK:heat.ambientTemperatureK);
      const normalized = Math.max(0,Math.min(1,(temperature-lower)/Math.max(upper-lower,1e-9)));
      if(segment.material instanceof B.StandardMaterial){
        segment.material.diffuseColor=B.Color3.Lerp(
          B.Color3.FromHexString("#3B528B"),
          B.Color3.FromHexString("#FDE725"),
          normalized);
        segment.material.alpha=seeInside?opacity/100:1;
      }
    });
    scene.device.position.x = sample?.positionM ?? mechanical.initialDisplacementM;
    scene.deviceMaterial.alpha = seeInside ? opacity / 100 : 1;
    scene.circuitMaterial.alpha = seeInside ? opacity / 100 : 1;
    for (const [id, mesh] of scene.addedShapes) {
      if (!project?.entities.some(entity => entity.id === id)) {
        mesh.material?.dispose();
        mesh.dispose();
        scene.addedShapes.delete(id);
      }
    }
    for (const entity of project?.entities ?? []) {
      if (!project) continue;
      let mesh = scene.addedShapes.get(entity.id);
      if (!mesh || mesh.metadata?.worldLabShape !== entity.shape) {
        if (mesh) { mesh.material?.dispose(); mesh.dispose(); }
        mesh = entity.shape === "box"
          ? B.MeshBuilder.CreateBox(entity.id, { size: 1 }, scene.scene)
          : entity.shape === "sphere"
            ? B.MeshBuilder.CreateSphere(entity.id, { diameter: 1, segments: 18 }, scene.scene)
            : B.MeshBuilder.CreateCylinder(entity.id, { diameter: 1, height: 1, tessellation: 24 }, scene.scene);
        const material = new B.StandardMaterial("visual-material-" + entity.id, scene.scene);
        mesh.material = material;
        mesh.metadata = { worldLabEntityId: entity.id, worldLabShape: entity.shape };
        scene.addedShapes.set(entity.id, mesh);
      }
      const settings=visualSettings.current;
      const plane=inspectionPlane(project,settings);
      const clipTargets=inspectionTargetIds(project,settings.selectedEntityId);
      const renderPosition=inspectionRenderPosition(project,settings,entity.id);
      mesh.position.copyFromFloats(...renderPosition);
      mesh.rotation.copyFromFloats(...(entity.rotationRadians??[0,0,0]));
      mesh.scaling.copyFromFloats(...entity.dimensionsMeters);
      mesh.isVisible=inspectionEntityVisible(project,settings,entity.id);
      if (mesh.material instanceof B.StandardMaterial) {
        mesh.material.diffuseColor = B.Color3.FromHexString(entity.color);
        const isInspectionTarget=clipTargets.has(entity.id);
        const inspectOpacity=isInspectionTarget&&(settings.mode==="transparent"||
          settings.mode==="xray"||settings.mode==="cutaway")?settings.opacity/100:1;
        mesh.material.alpha = (settings.mode==="xray"&&isInspectionTarget?
          Math.min(0.24,inspectOpacity):inspectOpacity)*entity.opacity;
        mesh.material.wireframe=settings.mode==="xray"&&isInspectionTarget;
        mesh.material.backFaceCulling=!(settings.mode==="xray"&&isInspectionTarget);
        mesh.material.needDepthPrePass=settings.mode==="xray"&&isInspectionTarget;
        mesh.material.clipPlane=plane&&isInspectionTarget?
          new B.Plane(plane.normal[0],plane.normal[1],plane.normal[2],-plane.offset):null;
      }
    }
  }, [modelKind, mechanical.initialDisplacementM, sample, seeInside, opacity,inspectionMode,cutawayAxis,cutawayNormal,cutawayFraction,explosionDistanceM,selectedEntityId, project, currentRun, heat]);

  useEffect(()=>{
    if(!collisionPlaying||!selectedCollision)return;
    let frame=0,previous=0;
    const tick=(now:number)=>{
      if(previous){
        const elapsed=Math.min(0.05,(now-previous)/1000);
        setCollisionTime(t=>advanceEventSafeTime(t,elapsed,collisionPlaybackRate,selectedCollision.durationSeconds,[selectedCollision.impactTimeSeconds]));
      }
      previous=now;frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(frame);
  },[collisionPlaying,selectedCollision,collisionPlaybackRate]);
  useEffect(()=>{
    if(selectedCollision&&collisionTime>=selectedCollision.durationSeconds)
      setCollisionPlaying(false);
  },[selectedCollision,collisionTime]);
  useEffect(()=>{
    const scene=sceneRef.current;
    if(!scene)return;
    for(const entity of project?.entities??[]){
      const mesh=scene.addedShapes.get(entity.id);
      if(!mesh)continue;
      mesh.position.x=collisionSample && selectedCollision?.leftEntityId===entity.id
        ?collisionSample.leftCenterXM:
        collisionSample && selectedCollision?.rightEntityId===entity.id
          ?collisionSample.rightCenterXM:entity.positionMeters[0];
    }
  },[collisionSample,selectedCollision,project]);
  useEffect(()=>{
    if(!spherePlaying||!selectedSphereRun)return;
    let frame=0,previous=0;
    const tick=(now:number)=>{
      if(previous){
        const dt=Math.min(0.05,(now-previous)/1000);
        setSphereTime(t=>advanceEventSafeTime(t,dt,spherePlaybackRate,selectedSphereRun.durationSeconds,[selectedSphereRun.impactTimeSeconds]));
      }
      previous=now;frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(frame);
  },[spherePlaying,selectedSphereRun,spherePlaybackRate]);
  useEffect(()=>{
    if(selectedSphereRun&&sphereTime>=selectedSphereRun.durationSeconds)
      setSpherePlaying(false);
  },[selectedSphereRun,sphereTime]);
  useEffect(()=>{
    const scene=sceneRef.current;
    if(!scene||!sphereSample||!selectedSphereRun)return;
    const first=scene.addedShapes.get(selectedSphereRun.firstEntityId);
    const second=scene.addedShapes.get(selectedSphereRun.secondEntityId);
    if(first)first.position.copyFromFloats(...sphereSample.firstCentreM);
    if(second)second.position.copyFromFloats(...sphereSample.secondCentreM);
  },[sphereSample,selectedSphereRun,project]);
  useEffect(()=>{
    if(!groupPlaying||!activeGroupRun)return;
    let frame=0,previous=0;
    const tick=(now:number)=>{
      if(previous){
        const dt=Math.min(0.05,(now-previous)/1000);
        setGroupTime(t=>advanceEventSafeTime(t,dt,groupRate,activeGroupRun.durationSeconds,activeGroupRun.events.map(event=>event.atSeconds)));
      }
      previous=now;frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(frame);
  },[groupPlaying,activeGroupRun,groupRate]);
  useEffect(()=>{
    if(activeGroupRun&&groupTime>=activeGroupRun.durationSeconds)setGroupPlaying(false);
  },[groupTime,activeGroupRun]);
  useEffect(()=>{
    if(!groupSample)return;
    const shapes=sceneRef.current?.addedShapes;
    for(const o of groupSample.objects){
      shapes?.get(o.entityId)?.position.copyFromFloats(...o.positionM);
    }
  },[groupSample,project]);
  useEffect(() => {
    if (!actuatorPlaying || !actuatorRun) return;
    let frame=0;
    let previous=0;
    const tick=(now:number)=>{
      if(previous) {
        const elapsed=Math.min(0.05,(now-previous)/1000);
        setActuatorTime(t=>Math.min(actuatorRun.input.durationSeconds,t+elapsed*actuatorRate));
      }
      previous=now;
      frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(frame);
  },[actuatorPlaying,actuatorRun,actuatorRate]);
  useEffect(()=>{
    if(actuatorRun && actuatorTime>=actuatorRun.input.durationSeconds)setActuatorPlaying(false);
  },[actuatorRun,actuatorTime]);
  useEffect(()=>{
    const scene=sceneRef.current;
    if(!scene || !selectedActuator || !actuatorSample)return;
    const mesh=scene.addedShapes.get(selectedActuator.source.entityId);
    const entity=project?.entities.find(x=>x.id===selectedActuator.source.entityId);
    if(mesh && entity) {
      mesh.position.y=entity.dimensionsMeters[1]/2+actuatorSample.heightM;
    }
  },[selectedActuator,actuatorSample,project]);

  useEffect(()=>{
    if(!fluidMotionPlaying||!fluidMotionRun)return;
    let frame=0,previous=0;
    const tick=(now:number)=>{
      if(previous){
        const elapsed=Math.min(0.05,(now-previous)/1000);
        setFluidMotionTime(t=>Math.min(fluidMotionRun.input.durationSeconds,
          t+elapsed*fluidMotionRate));
      }
      previous=now;frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(frame);
  },[fluidMotionPlaying,fluidMotionRun,fluidMotionRate]);
  useEffect(()=>{
    if(fluidMotionRun && fluidMotionTime>=fluidMotionRun.input.durationSeconds)
      setFluidMotionPlaying(false);
  },[fluidMotionRun,fluidMotionTime]);
  useEffect(()=>{
    const scene=sceneRef.current;
    if(!scene||!selectedFluidMotion||!fluidMotionSample)return;
    const mesh=scene.addedShapes.get(selectedFluidMotion.source.entityId);
    const entity=project?.entities.find(x=>x.id===selectedFluidMotion.source.entityId);
    if(mesh&&entity)
      mesh.position.y=fluidMotionSample.bottomHeightM+entity.dimensionsMeters[1]/2;
  },[selectedFluidMotion,fluidMotionSample,project]);
  useEffect(()=>{
    const scene=sceneRef.current?.scene;
    if(!scene||!selectedFluidMotion)return;
    const water=B.MeshBuilder.CreateGround("fluid-motion-assumed-surface",
      {width:12,height:12},scene);
    water.position.y=selectedFluidMotion.input.waterSurfaceHeightM;
    const color=new B.StandardMaterial("fluid-motion-assumed-water",scene);
    color.diffuseColor=new B.Color3(0.05,0.55,0.9);
    color.alpha=0.25;
    color.backFaceCulling=false;
    water.material=color;
    water.isPickable=false;
    return ()=>{water.dispose();color.dispose();};
  },[selectedFluidMotion]);
  useEffect(()=>{
    if(!chemicalPlaying||!chemicalRun)return;
    let frame=0,previous=0;
    const tick=(now:number)=>{
      if(previous){
        const elapsed=Math.min(0.05,(now-previous)/1000);
        setChemicalTime(t=>Math.min(chemicalRun.input.durationSeconds,t+elapsed));
      }
      previous=now;
      frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(frame);
  },[chemicalPlaying,chemicalRun]);
  useEffect(()=>{
    if(chemicalRun&&chemicalTime>=chemicalRun.input.durationSeconds)
      setChemicalPlaying(false);
  },[chemicalTime,chemicalRun]);
  useEffect(() => {
    if (!dropPlaying || !dropRun) return;
    let frame = 0;
    let previous = 0;
    const tick = (now: number) => {
      if (previous) {
        const elapsed = Math.min(0.05, (now - previous) / 1000);
        setDropTime(t => Math.min(dropRun.input.durationSeconds, t + elapsed * dropPlaybackRate));
      }
      previous = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [dropPlaying, dropRun, dropPlaybackRate]);
  useEffect(() => {
    if (dropRun && dropTime >= dropRun.input.durationSeconds) setDropPlaying(false);
  }, [dropRun, dropTime]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || !selectedDrop || !dropSample) return;
    const mesh = scene.addedShapes.get(selectedDrop.source.entityId);
    if (mesh) {
      mesh.position.y = selectedDrop.input.supportingHalfHeightM + dropSample.heightAboveGroundM;
    }
  }, [selectedDrop, dropSample, project]);

  useEffect(() => {
    if (!playing || !currentRun) return;
    let frame = 0;
    lastFrame.current = null;
    const tick = (now: number) => {
      if (lastFrame.current !== null) {
        const elapsed = Math.max(0, Math.min(0.25, (now - lastFrame.current) / 1000));
        setTimeSeconds((value) => advanceTimeEngine(currentRun,
          createTimeEngineState(currentRun,{wallTimeUTC:new Date().toISOString(),
            simulationTimeSeconds:value,playbackRate,direction:playbackDirection,
            paused:false,timezoneDisplay}),elapsed).simulationTimeSeconds);
      }
      lastFrame.current = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); lastFrame.current = null; };
  }, [playing, currentRun, playbackRate,playbackDirection,timezoneDisplay]);
  useEffect(() => {
    if(!currentRun)return;
    if(playbackDirection==="forward"&&timeSeconds>=currentRun.time.simulatedDurationSeconds)
      setPlaying(false);
    else if(playbackDirection==="reverse-recording"&&timeSeconds<=0)
      setPlaying(false);
  }, [currentRun,timeSeconds,playbackDirection]);

  function restoreRunsForProject(projectId: string) {
    const epoch=++restoreRunsEpoch.current;
    void listLocalWorldLabScientificEvidence(projectId).then(saved=>{
      if(epoch===restoreRunsEpoch.current)setScientificEvidence(saved);
    }).catch(cause=>{
      if(epoch===restoreRunsEpoch.current)setError(cause instanceof Error?
        cause.message:"Stored material and gravity evidence is unreadable.");
    });
    void listLocalWorldLabRuns(projectId).then(saved=>{
      if(epoch!==restoreRunsEpoch.current)return;
      setRuns(saved);
      const last=saved.at(-1);
      if(!last) {setRunId("");return;}
      setRunId(last.id);
      setTimeSeconds(0);setPlaying(false);setDirty(false);
      setModelKind(last.inputs.kind);
      if(last.inputs.kind==="damped-oscillator")setMechanical(last.inputs);
      else if(last.inputs.kind==="rc-circuit")setCircuit(last.inputs);
      else setHeat(last.inputs);
    }).catch(cause=>{
      if(epoch===restoreRunsEpoch.current)setError(cause instanceof Error?cause.message:"Saved experiment history is unreadable.");
    });
  }
  function changeMechanical<K extends keyof DampedOscillator>(key: K, value: DampedOscillator[K]) {
    setMechanical((current) => ({ ...current, [key]: value }));
    setDirty(true); setPlaying(false);
  }
  function changeCircuit<K extends keyof RCCircuit>(key: K, value: RCCircuit[K]) {
    setCircuit((current) => ({ ...current, [key]: value }));
    setDirty(true); setPlaying(false);
  }
  function changeHeat<K extends keyof HeatRod>(key: K, value: HeatRod[K]) {
    setHeat(current=>({...current,[key]:value}));
    setDirty(true);setPlaying(false);
  }
  function runModel(input: ModelInput, source: AssumedMassSource | null = null) {
    setDropPlaying(false);
    setActuatorPlaying(false);
    setError("");
    try {
      const startedAtUTC=new Date().toISOString();
      const next = runExperiment(input, {
        id: window.crypto.randomUUID(), parentRunId: currentRun?.id ?? null,
        sourceRun:currentRun,startedAtUTC,
        worldDateUTC: startedAtUTC, assumedMassSource: source,
      });
      setRuns((previous) => [...previous.slice(-19), next]);
      setWorkspaceDirty(true);
      if (project && savedRevision !== null) {
        void saveLocalWorldLabRun(project.id,next).catch(cause=>
          setError((cause instanceof Error?cause.message:"Could not archive the experiment.")+
            " Export the run JSON to keep it."));
      }
      setRunId(next.id);
      setComparisonRunId("");
      setTimeSeconds(0);
      setPlaybackDirection("forward");
      setDirty(false);
      setPlaying(true);
      setMessage(source
        ? "Simulation uses the selected invented solid's assumed density as a lumped mass. It does not prove real material behavior."
        : "Computed locally with a bounded scientific model. The 3D object is an illustration of solver output.");
      telemetry?.finish("success");
    } catch (cause) {
      telemetry?.finish("failure", "WORLD_LAB_MODEL_RUN_FAILED");
      setError(cause instanceof Error ? cause.message : "This experiment could not be calculated.");
    }
  }
  function branchReferenceRun(input:ModelInput) {
    if(!currentRun)return;
    setModelKind(input.kind);
    if(input.kind==="damped-oscillator")setMechanical(input);
    else if(input.kind==="rc-circuit")setCircuit(input);
    else setHeat(input);
    // Keep the material-to-mass provenance only if the derived mass itself is unchanged.
    const retainedMassSource=input.kind==="damped-oscillator"&&
      currentRun.inputs.kind==="damped-oscillator"&&currentRun.assumedMassSource&&
      input.massKg===currentRun.inputs.massKg?currentRun.assumedMassSource:null;
    runModel(input,retainedMassSource);
  }
  function start() {
    runModel(modelKind === "damped-oscillator" ? mechanical : modelKind === "heat-rod" ? heat : circuit);
  }
  function startWithSelectedSolid() {
    if (!project || !selectedEntity) { telemetry?.finish("failure", "WORLD_LAB_SELECTION_REQUIRED"); return; }
    try {
      const derived = deriveOscillatorFromSolid(project, selectedEntity.id, mechanical);
      setModelKind("damped-oscillator");
      setMechanical(derived.input);
      runModel(derived.input, derived.source);
    } catch (cause) {
      telemetry?.finish("failure", "WORLD_LAB_SOLID_DERIVATION_FAILED");
      setError(cause instanceof Error ? cause.message : "This shape cannot be used as a mass yet.");
    }
  }
  function startDropWithSelectedSolid() {
    if (!project || !selectedEntity) { telemetry?.finish("failure", "WORLD_LAB_SELECTION_REQUIRED"); return; }
    setError("");
    try {
      const derived = deriveDropInput(project, selectedEntity.id, {
        heightM: dropHeight, restitution: dropBounce,
      });
      const result = runDropExperiment(derived.input, derived.source);
      setPlaying(false);
      setActuatorPlaying(false);
      setActuatorRun(null);
      setDropRun(result);
      setDropTime(0);
      setDropPlaying(true);
      setMessage("Calculated a free-fall and flat-ground contact experiment using assumed density. " +
        "The 3D motion is a solver visualization, not proof of material strength.");
      telemetry?.finish("success");
    } catch (cause) {
      telemetry?.finish("failure", "WORLD_LAB_DROP_EXPERIMENT_FAILED");
      setDropPlaying(false);
      setError(cause instanceof Error ? cause.message : "This solid cannot yet be tested.");
    }
  }

  function startActuatorWithSelectedSolid(wired=false) {
    if(!project || !selectedEntity) { telemetry?.finish("failure", "WORLD_LAB_SELECTION_REQUIRED"); return; }
    setError("");
    try {
      const thermal=actuatorHeatEnabled?{thermal:{
        initialTemperatureK:293.15,ambientTemperatureK:293.15,
        heatCapacityJPerK:coilHeatCapacity,coolingWPerK:coilCooling,
        resistanceTemperatureCoefficientPerK:0.004}}:{};
      const powerEvent=actuatorPowerOffAt===null?{}:{powerOffAtSeconds:actuatorPowerOffAt};
      const wiredRun=wired?runNetworkMotorExperiment(project,selectedEntity.id,{
        forceConstantNPerA:actuatorConstant,...thermal,...powerEvent,
      }):null;
      const derived=wiredRun?null:deriveActuatorInput(project,selectedEntity.id,{
        supplyVoltageV:actuatorVoltage,forceConstantNPerA:actuatorConstant,...thermal,...powerEvent,
      });
      const result=wiredRun?.motor??runActuatorExperiment(
        derived!.input,derived!.source);
      setWiredMotorRun(wiredRun);setDigitalMotorRun(null);
      const numericalAudit=verifyActuatorNumerics(result);
      setActuatorAudit(numericalAudit);
      setPlaying(false);
      setDropPlaying(false);
      setDropRun(null);
      setActuatorRun(result);
      setActuatorTime(0);
      setActuatorPlaying(true);
      setMessage("Calculated electrical energy, coil current, back-EMF, gravity and actuator motion together. " +
        "All material and motor values remain hypothetical user assumptions.");
      telemetry?.finish("success");
    } catch(cause) {
      telemetry?.finish("failure", "WORLD_LAB_ACTUATOR_EXPERIMENT_FAILED");
      setActuatorPlaying(false);
      setError(cause instanceof Error?cause.message:"The electromechanical model cannot run with these parameters.");
    }
  }

  function startDigitalMotor(outputId:string) {
    if(!project||!selectedEntity||!project.digitalNetworks?.[0]) { telemetry?.finish("failure", "WORLD_LAB_DIGITAL_NETWORK_REQUIRED"); return; }
    setError("");
    try {
      const thermal=actuatorHeatEnabled?{thermal:{
        initialTemperatureK:293.15,ambientTemperatureK:293.15,
        heatCapacityJPerK:coilHeatCapacity,coolingWPerK:coilCooling,
        resistanceTemperatureCoefficientPerK:0.004}}:{};
      const powerEvent=actuatorPowerOffAt===null?{}:{powerOffAtSeconds:actuatorPowerOffAt};
      const result=runDigitalMotorExperiment(project,project.digitalNetworks[0].id,
        outputId,selectedEntity.id,actuatorVoltage,{
          forceConstantNPerA:actuatorConstant,...thermal,...powerEvent,
        });
      setPlaying(false);setDropPlaying(false);setDropRun(null);
      setWiredMotorRun(null);setDigitalMotorRun(result);
      setActuatorRun(result.motor);
      setActuatorAudit(verifyActuatorNumerics(result.motor));
      setActuatorTime(0);setActuatorPlaying(true);
      setMessage("A calculated Boolean output now controls assumed actuator voltage. "+
        "This is an ideal static relay, not a real digital controller.");
      telemetry?.finish("success");
    }catch(cause){
      telemetry?.finish("failure", "WORLD_LAB_DIGITAL_MOTOR_FAILED");
      setActuatorPlaying(false);
      setError(cause instanceof Error?cause.message:
        "The invented digital controller cannot power this solid.");
    }
  }

  const observerProjectId=project?.id;
  useEffect(()=>{
    const current=projectForEdits.current,camera=sceneRef.current?.camera;
    if(!current||!camera||current.id!==observerProjectId||cameraRestoredProject.current===current.id)return;
    camera.position.copyFromFloats(...current.camera.positionMeters);
    camera.setTarget(new B.Vector3(...current.camera.lookingAtMeters));
    cameraRestoredProject.current=current.id;
  },[observerProjectId]);

  function saveObserverViewpoint(){
    const current=projectForEdits.current,camera=sceneRef.current?.camera;
    if(!current||!camera)return;
    try{
      const target=camera.getTarget();
      const next=parseWorldLabProject({...current,camera:{
        positionMeters:[camera.position.x,camera.position.y,camera.position.z],
        lookingAtMeters:[target.x,target.y,target.z],
      }});
      const edit=recordWorldLabEdit(editHistory.current,current,next);
      if(edit.changed){editHistory.current=edit.history;setEditEpoch(n=>n+1);
        setProject(edit.project);setWorkspaceDirty(true);}
      cameraRestoredProject.current=current.id;
      setMessage("Observer viewpoint saved inside this invention.");
      setError("");
    }catch(cause){setError(cause instanceof Error?cause.message:"Viewpoint could not be saved.");}
  }
  function restoreObserverViewpoint(){
    const current=projectForEdits.current,camera=sceneRef.current?.camera;
    if(!current||!camera)return;
    camera.position.copyFromFloats(...current.camera.positionMeters);
    camera.setTarget(new B.Vector3(...current.camera.lookingAtMeters));
    setMessage("Restored the saved observer viewpoint.");
  }
  function returnObserverToSurface(){
    const camera=sceneRef.current?.camera;if(!camera)return;
    camera.position.copyFromFloats(0,1.65,-8);
    camera.setTarget(new B.Vector3(0,1.2,0));
    setMessage("Returned to the illustrative surface starting point. Save the viewpoint to retain it.");
  }
  function lookBy(yawDegrees:number,pitchDegrees:number){
    const camera=sceneRef.current?.camera;if(!camera)return;
    camera.rotation.y+=yawDegrees*Math.PI/180;
    camera.rotation.x=Math.max(-1.553,Math.min(1.553,camera.rotation.x+pitchDegrees*Math.PI/180));
  }
  function levelHorizon(){
    const camera=sceneRef.current?.camera;if(camera)camera.rotation.x=0;
  }
  function walkBy(direction:1|-1){
    const camera=sceneRef.current?.camera;if(!camera)return;
    const range=observerRangeMetres([camera.position.x,camera.position.y,camera.position.z],
      [camera.getTarget().x,camera.getTarget().y,camera.getTarget().z]);
    const forward=camera.getForwardRay().direction.clone();forward.y=0;
    if(forward.lengthSquared()<1e-6)return;
    forward.normalize();
    const next=camera.position.add(forward.scale(direction*Math.min(observerAdaptiveStepMetres(range),0.6)));
    if(next.length()>OBSERVER_BOUNDS_METRES.maxRadius||next.y<OBSERVER_BOUNDS_METRES.minHeight)return;
    camera.position.copyFrom(next);
  }
  function focusSelected() {
    const camera = sceneRef.current?.scene.activeCamera;
    if (!(camera instanceof B.UniversalCamera) || !selectedEntity) return;
    const [x,y,z] = selectedEntity.positionMeters;
    const distance = Math.max(2, Math.max(...selectedEntity.dimensionsMeters) * 3);
    camera.position.copyFromFloats(x, y + 1, z - distance);
    camera.setTarget(new B.Vector3(x,y,z));
  }
  function editPosition(axis: 0 | 1 | 2, numberValue: number) {
    if (!selectedEntity || !Number.isFinite(numberValue) ||
        numberValue < -100000 || numberValue > 100000) return;
    const next = [...selectedEntity.positionMeters] as [number, number, number];
    next[axis] = numberValue;
    editSelected({positionMeters: next});
  }
  function editDimension(axis: 0 | 1 | 2, numberValue: number) {
    if (!selectedEntity || !Number.isFinite(numberValue) ||
        numberValue < 0.001 || numberValue > 10000) return;
    const next = [...selectedEntity.dimensionsMeters] as [number, number, number];
    if (selectedEntity.shape === "sphere") next.fill(numberValue);
    else if (selectedEntity.shape === "cylinder" && axis !== 1) {
      next[0] = numberValue;
      next[2] = numberValue;
    } else next[axis] = numberValue;
    editSelected({dimensionsMeters: next});
  }
  function zoomView(direction: 1 | -1) {
    const scene = sceneRef.current;
    if (!scene) return;
    const camera = scene.scene.activeCamera;
    if (!(camera instanceof B.UniversalCamera)) return;
    const range=observerRangeMetres([camera.position.x,camera.position.y,camera.position.z],
      [camera.getTarget().x,camera.getTarget().y,camera.getTarget().z]);
    const move = camera.getForwardRay().direction.scale(direction * observerAdaptiveStepMetres(range));
    const next = camera.position.add(move);
    if (next.length() > OBSERVER_BOUNDS_METRES.maxRadius || next.y < OBSERVER_BOUNDS_METRES.minHeight) return;
    camera.position.copyFrom(next);
  }
  function drawOpticalReference(run:import("@/lib/world-lab/optics").OpticalInterfaceRun|null){
    for(const item of opticalLinesRef.current)item.dispose();
    opticalLinesRef.current=[];
    const current=sceneRef.current;
    if(!run||!current)return;
    const incident=run.incidentAngleDegrees*Math.PI/180;
    const reflected=run.reflectedAngleDegrees*Math.PI/180;
    const origin=new B.Vector3(0,0,0);
    const add=(name:string,coordinates:B.Vector3[],color:B.Color3)=>{
      const line=B.MeshBuilder.CreateLines(name,{points:coordinates,
        updatable:false},current.scene);
      line.color=color;line.isPickable=false;
      opticalLinesRef.current.push(line);
    };
    // The origin and metre-scale lengths are illustrative, not actual
    // positions or dimensions of any inventor-authored solid.
    add("optics-interface-normal",[
      new B.Vector3(0,-4,0),new B.Vector3(0,4,0),
    ],new B.Color3(0.7,0.7,0.7));
    add("optics-incident",[
      new B.Vector3(-4*Math.cos(incident),-4*Math.sin(incident),0),origin,
    ],new B.Color3(1,0.9,0.2));
    add("optics-reflected",[
      origin,new B.Vector3(-4*Math.cos(reflected),4*Math.sin(reflected),0),
    ],new B.Color3(1,0.55,0.1));
    if(run.transmittedAngleDegrees!==null){
      const a=run.transmittedAngleDegrees*Math.PI/180;
      add("optics-refracted",[
        origin,new B.Vector3(4*Math.cos(a),4*Math.sin(a),0),
      ],new B.Color3(0.2,0.85,1));
    }
  }
  function drawAuthoredOpticalTrace(run:import("@/lib/world-lab/optical-ray-trace").OpticalRayTrace|null){
    drawOpticalReference(null);
    const scene=sceneRef.current;
    if(!run||!scene)return;
    for(const [index,part] of run.segments.entries()){
      if(part.kind==="limit")continue;
      const start=B.Vector3.FromArray(part.startMeters);
      const end=B.Vector3.FromArray(part.endMeters);
      if(B.Vector3.DistanceSquared(start,end)<1e-12)continue;
      const line=B.MeshBuilder.CreateLines("invented-optic-segment-"+index,{
        points:[start,end],updatable:false,
      },scene.scene);
      const strength=part.survivingRayPowerFraction;
      line.color=part.kind==="total-internal-reflection"?
        new B.Color3(1,0.5,0.1):
        new B.Color3(0.2+0.8*strength,0.9*strength,1);
      line.isPickable=false;
      opticalLinesRef.current.push(line);
    }
  }
  function invalidateWorldLabResults(){
    drawOpticalReference(null);
    setDropPlaying(false);setDropRun(null);setFluidRun(null);
    setFluidMotionPlaying(false);setFluidMotionRun(null);
    setActuatorPlaying(false);setActuatorRun(null);setActuatorAudit(null);
    setWiredMotorRun(null);setDigitalMotorRun(null);setBeamRun(null);setDcRun(null);setRemoteJob(null);
    setCollisionPlaying(false);setCollisionRun(null);setCollisionTime(0);
    setGroupPlaying(false);setGroupRun(null);setGroupTime(0);
    setSpherePlaying(false);setSphereRun(null);setSphereTime(0);
  }
  function mutateProject(transform:(current:WorldLabProject)=>WorldLabProject){
    const current=projectForEdits.current;
    if(!current)return;
    try{
      const edit=recordWorldLabEdit(editHistory.current,current,transform(current));
      if(!edit.changed)return;
      editHistory.current=edit.history;setEditEpoch(n=>n+1);
      invalidateWorldLabResults();
      setProject(edit.project);setWorkspaceDirty(true);setError("");
    }catch(err){setError(err instanceof Error?err.message:"Edit rejected.");}
  }
  function travelEdit(direction:"undo"|"redo"){
    const current=projectForEdits.current;
    if(!current)return;
    try{
      const step=travelWorldLabEdit(editHistory.current,current,direction);
      if(!step)return;
      editHistory.current=step.history;setEditEpoch(n=>n+1);
      invalidateWorldLabResults();
      setProject(step.project);
      setSelectedEntityId(id=>step.project.entities.some(e=>e.id===id)?id:"");
      setWorkspaceDirty(true);
      setMessage(direction==="undo"?"Undid invention edit. Save to keep this version.":
        "Redid invention edit. Save to keep this version.");
      setError("");
    }catch(err){setError(err instanceof Error?err.message:"Cannot restore edit.");}
  }
  async function loadAccountBackups(){
    if(!cloudBackupsEnabled||cloudBusy)return;
    setCloudBusy(true);setCloudError("");
    try{
      const response=await fetch("/api/world-lab/projects",{
        credentials:"same-origin",cache:"no-store",
      });
      const body=await response.json() as WorldLabCloudReply;
      if(!response.ok||!body.backups)
        throw new Error(body.error||body.code||"Account backups are unavailable.");
      setCloudBackups(body.backups);
      setCloudStatus("Account backup list refreshed without changing local files.");
    }catch(error){
      setCloudError(error instanceof Error?error.message:"Unable to inspect account backups.");
    }finally{setCloudBusy(false);}
  }
  async function saveAccountBackup(){
    if(!cloudBackupsEnabled||cloudBusy||!project)return;
    setCloudBusy(true);setCloudError("");
    try{
      const token=cloudRevisionTokens[project.id]??null;
      const response=await fetch("/api/world-lab/projects",{
        method:"POST",credentials:"same-origin",
        headers:{"content-type":"application/json"},
        body:JSON.stringify({project,expectedServerRevision:token}),
      });
      const body=await response.json() as WorldLabCloudReply;
      if(!response.ok||!body.backup)
        throw new Error(body.error||body.code||"Could not save project backup.");
      const saved=body.backup;
      setCloudRevisionTokens(previous=>({...previous,
        [saved.projectId]:saved.serverRevision}));
      setCloudBackups(previous=>[saved,...previous.filter(x=>x.projectId!==saved.projectId)]);
      setCloudStatus("Cloud backup saved with an independent revision token. Your local project was not replaced.");
    }catch(error){
      setCloudError(error instanceof Error?error.message:
        "Cloud backup could not be saved. Local project is unchanged.");
    }finally{setCloudBusy(false);}
  }
  async function downloadAccountBackup(id:string){
    if(!cloudBackupsEnabled||cloudBusy)return;
    setCloudBusy(true);setCloudError("");
    try{
      const response=await fetch("/api/world-lab/projects/"+encodeURIComponent(id),{
        credentials:"same-origin",cache:"no-store",
      });
      const body=await response.json() as WorldLabCloudReply;
      if(!response.ok||!body.project)
        throw new Error(body.error||body.code||"This project backup cannot be opened.");
      const archived=parseWorldLabProject(body.project);
      downloadJson("world-lab-account-backup-"+archived.id+".json",archived);
      setCloudStatus("Downloaded an account backup. The open local design was not modified.");
    }catch(error){
      setCloudError(error instanceof Error?error.message:"Backup download failed.");
    }finally{setCloudBusy(false);}
  }
  /**
   * Explicit cloud-to-device transfer makes an independent project ID.
   * The current unsaved scene, saved local revision and model runs are untouched.
   */
  async function saveCloudBackupAsDeviceCopy(id:string,revision?:number){
    if(!cloudBackupsEnabled||cloudBusy)return;
    setCloudBusy(true);setCloudError("");
    try{
      const url="/api/world-lab/projects/"+encodeURIComponent(id)+
        (revision===undefined?"":"/versions/"+revision);
      const response=await fetch(url,{credentials:"same-origin",cache:"no-store"});
      const body=await response.json() as WorldLabCloudReply;
      if(!response.ok||!body.project)
        throw new Error(body.error||body.code||"Cannot retrieve this account project.");
      if(revision!==undefined&&body.version?.serverRevision!==revision)
        throw new Error("Cloud version does not match the selected snapshot.");
      const remote=parseWorldLabProject(body.project);
      if(remote.id!==id)throw new Error("Cloud project identity mismatch.");
      const now=new Date().toISOString();
      const copy=parseWorldLabProject({...remote,
        id:crypto.randomUUID(),
        title:remote.title,
        revision:0,createdAt:now,updatedAt:now});
      // A brand new device-side identity; atomic insert cannot overwrite a
      // different local project even when their source names are identical.
      await putLocalWorldLabArchive(copy,null,[]);
      setSavedProjects(await listLocalWorldLabProjects());
      setCloudStatus("Saved an independent local copy of "+copy.title+
        ". Open it from Saved local projects. Your current invention is unchanged.");
    }catch(error){
      setCloudError(error instanceof Error?error.message:
        "Cloud invention could not be copied to this device.");
    }finally{setCloudBusy(false);}
  }
  async function loadAccountScience(id:string){
    if(!cloudBackupsEnabled||cloudBusy)return;
    setCloudBusy(true);setCloudError("");
    try{
      const response=await fetch("/api/world-lab/projects/"+encodeURIComponent(id)+
        "/evidence",{credentials:"same-origin",cache:"no-store"});
      const data=await response.json() as WorldLabCloudReply;
      if(!response.ok||!Array.isArray(data.evidence))
        throw new Error(data.error||data.code||"Account scientific evidence list is unavailable.");
      setCloudScience(old=>({...old,[id]:data.evidence as WorldLabCloudScience[]}));
      setCloudScienceFor(id);
      setCloudStatus("Loaded account-owned scientific evidence without changing this device.");
    }catch(cause){
      setCloudError(cause instanceof Error?cause.message:"Account evidence is unavailable.");
    }finally{setCloudBusy(false);}
  }
  async function uploadAccountScience(id:string,latestRevision:number){
    if(!cloudBackupsEnabled||cloudBusy||!project||
      project.id!==id||scientificEvidence.length===0)return;
    const records=scientificEvidence.filter(r=>r.projectId===id&&
      r.projectRevision<=latestRevision);
    if(records.length===0){
      setCloudError("Back up the matching project revision before uploading these experiments.");
      return;
    }
    if(!window.confirm("Upload "+records.length+
      " recorded hypothetical scientific experiments to your private account? "+
      "The evidence will remain stored until explicitly deleted."))return;
    setCloudBusy(true);setCloudError("");
    try{
      for(const record of records){
        const response=await fetch("/api/world-lab/projects/"+
          encodeURIComponent(id)+"/evidence",{
          method:"POST",credentials:"same-origin",
          headers:{"content-type":"application/json"},
          body:JSON.stringify({evidence:record}),
        });
        const data=await response.json() as WorldLabCloudReply;
        if(!response.ok||!data.ok)
          throw new Error(data.error||data.code||
            "An account evidence upload was rejected. Earlier records may have been saved.");
      }
      setCloudStatus("Uploaded "+records.length+
        " selected science records; local projects and saved runs remain unchanged.");
      const refresh=await fetch("/api/world-lab/projects/"+
        encodeURIComponent(id)+"/evidence",{credentials:"same-origin",cache:"no-store"});
      const result=await refresh.json() as WorldLabCloudReply;
      if(refresh.ok&&Array.isArray(result.evidence)){
        setCloudScience(prev=>({...prev,[id]:result.evidence as WorldLabCloudScience[]}));
        setCloudScienceFor(id);
      }
    }catch(cause){
      setCloudError(cause instanceof Error?cause.message:
        "Scientific account upload failed. Device evidence is unchanged.");
    }finally{setCloudBusy(false);}
  }
  async function getAccountScienceRecord(id:string,evidenceId:string,keep=false){
    if(!cloudBackupsEnabled||cloudBusy)return;
    setCloudBusy(true);setCloudError("");
    try{
      const response=await fetch("/api/world-lab/projects/"+
        encodeURIComponent(id)+"/evidence/"+encodeURIComponent(evidenceId),{
          credentials:"same-origin",cache:"no-store",
        });
      const data=await response.json() as WorldLabCloudReply;
      if(!response.ok||!data.evidence||Array.isArray(data.evidence))
        throw new Error(data.error||data.code||"Scientific evidence cannot be retrieved.");
      const record=parseScientificEvidenceRecord(data.evidence);
      if(record.id!==evidenceId||record.projectId!==id)
        throw new Error("Cloud scientific record has mismatched identity.");
      if(keep){
        if(!project||project.id!==id||savedRevision===null)
          throw new Error("Open a locally saved copy of the matching invention first.");
        if(record.projectRevision>savedRevision)
          throw new Error("This evidence was computed from a newer project revision. "+
            "Restore that revision first.");
        await saveLocalWorldLabScientificEvidence(record);
        setScientificEvidence(old=>old.some(x=>x.id===record.id)?
          old:[...old,record].sort((a,b)=>a.createdAt.localeCompare(b.createdAt)));
        setCloudStatus("Added the selected immutable record to local device history.");
      }else{
        downloadJson("world-lab-science-"+evidenceId+".json",record);
        setCloudStatus("Downloaded the selected account scientific evidence.");
      }
    }catch(cause){
      setCloudError(cause instanceof Error?cause.message:
        "Scientific evidence retrieval failed.");
    }finally{setCloudBusy(false);}
  }
  async function removeAccountScience(id:string,evidenceId:string){
    if(!cloudBackupsEnabled||cloudBusy||
      !window.confirm("Delete this cloud scientific evidence permanently? "+
        "Downloaded or device-local copies are unaffected."))return;
    setCloudBusy(true);setCloudError("");
    try{
      const response=await fetch("/api/world-lab/projects/"+
        encodeURIComponent(id)+"/evidence/"+encodeURIComponent(evidenceId),{
          method:"DELETE",credentials:"same-origin",
        });
      const data=await response.json() as WorldLabCloudReply;
      if(!response.ok||!data.ok)
        throw new Error(data.error||data.code||"The account record was not deleted.");
      setCloudScience(prev=>({...prev,
        [id]:(prev[id]??[]).filter(r=>r.id!==evidenceId)}));
      setCloudStatus("Deleted account evidence. Saved device copies were not modified.");
    }catch(cause){
      setCloudError(cause instanceof Error?cause.message:
        "Cloud scientific evidence deletion failed.");
    }finally{setCloudBusy(false);}
  }
  async function loadAccountBackupVersions(id:string){
    if(!cloudBackupsEnabled||cloudBusy)return;
    setCloudBusy(true);setCloudError("");
    try{
      const response=await fetch("/api/world-lab/projects/"+encodeURIComponent(id)+"/versions",{
        credentials:"same-origin",cache:"no-store",
      });
      const body=await response.json() as WorldLabCloudReply;
      if(!response.ok||!body.versions)
        throw new Error(body.error||body.code||"Could not load backup history.");
      setCloudVersions(previous=>({...previous,[id]:body.versions!}));
      setCloudHistoryFor(id);
      setCloudStatus("Loaded backup history. Your local invention was not changed.");
    }catch(error){
      setCloudError(error instanceof Error?error.message:"Backup history unavailable.");
    }finally{setCloudBusy(false);}
  }
  async function downloadAccountBackupVersion(id:string,revision:number){
    if(!cloudBackupsEnabled||cloudBusy)return;
    setCloudBusy(true);setCloudError("");
    try{
      const response=await fetch("/api/world-lab/projects/"+encodeURIComponent(id)+
        "/versions/"+revision,{credentials:"same-origin",cache:"no-store"});
      const body=await response.json() as WorldLabCloudReply;
      if(!response.ok||!body.project||body.version?.serverRevision!==revision)
        throw new Error(body.error||body.code||"Could not retrieve the selected snapshot.");
      const archived=parseWorldLabProject(body.project);
      if(archived.id!==id)throw new Error("Snapshot identity mismatch.");
      downloadJson("world-lab-"+id+"-backup-"+revision+".json",archived);
      setCloudStatus("Downloaded an immutable snapshot. The local editor was not overwritten.");
    }catch(error){
      setCloudError(error instanceof Error?error.message:"Could not download this version.");
    }finally{setCloudBusy(false);}
  }
  async function deleteAccountBackup(id:string,revision:number){
    if(!cloudBackupsEnabled||cloudBusy||
      !window.confirm("Delete this account backup and its version history? Local projects and downloaded files are not affected."))return;
    setCloudBusy(true);setCloudError("");
    try{
      const response=await fetch("/api/world-lab/projects/"+encodeURIComponent(id),{
        method:"DELETE",credentials:"same-origin",
        headers:{"content-type":"application/json"},
        body:JSON.stringify({expectedServerRevision:revision}),
      });
      const body=await response.json() as WorldLabCloudReply;
      if(!response.ok||!body.ok)
        throw new Error(body.error||body.code||"Cloud backup deletion failed.");
      setCloudBackups(previous=>previous.filter(x=>x.projectId!==id));
      setCloudRevisionTokens(previous=>{const next={...previous};delete next[id];return next;});
      setCloudVersions(previous=>{const next={...previous};delete next[id];return next;});
      setCloudScience(previous=>{const next={...previous};delete next[id];return next;});
      setCloudScienceFor(previous=>previous===id?null:previous);
      setCloudHistoryFor(previous=>previous===id?null:previous);
      setCloudStatus("Account backup deleted. Device-local inventions were not touched.");
    }catch(error){
      setCloudError(error instanceof Error?error.message:"Backup was not deleted.");
    }finally{setCloudBusy(false);}
  }
  async function submitRemoteJob(selectedKind=remoteKind,gravity?:GravityConfig){
    if(!remoteJobsEnabled||!project||remoteBusy)return;
    if(!window.confirm("Send this portable invention and the selected scientific assumptions "+
      "to your authenticated account's science worker? The cloud retains its job inputs and "+
      "evidence according to server retention; your local invention is not replaced."))return;
    setRemoteKind(selectedKind);
    setRemoteBusy(true);setRemoteError("");
    try{
      if(selectedKind!=="dc-network"&&selectedKind!=="chemical-thermal"&&selectedKind!=="multi-sphere"&&
        selectedKind!=="exhaustive-logic"&&selectedKind!=="chemical-sweep"&&
        selectedKind!=="newton-gravity"&&!selectedEntityId)
        throw new Error("Select an invented solid before submitting this experiment.");
      const body=selectedKind==="newton-gravity"?{
        kind:selectedKind,project,
        ...(gravity??{
          bodyIds:groupSpheres.slice(0,32).map(s=>s.id),
          velocities:Object.fromEntries(groupSpheres.slice(0,32).map(s=>[
            s.id,groupVelocities[s.id]??[0,0,0],
          ])),
          durationSeconds:30,integrationSteps:480,
        }),
      }:selectedKind==="structural-sweep"?{
        kind:selectedKind,project,entityId:selectedEntityId,tipForceN:beamLoadN,
      }:selectedKind==="chemical-sweep"?{
        kind:selectedKind,project,chemicalInput,
      }:selectedKind==="exhaustive-logic"?{
        kind:selectedKind,project,networkId:project.digitalNetworks?.[0]?.id,
      }:selectedKind==="multi-sphere"?{
        kind:selectedKind,project,
        velocities:Object.fromEntries(groupSpheres.map((s,i)=>[
          s.id,groupVelocities[s.id]??(i===0?[2,0,0]:[0,0,0]),
        ])),
        restitution:groupRestitution,durationSeconds:5,
      }:selectedKind==="dc-network"?{kind:selectedKind,project}:
        selectedKind==="chemical-thermal"?{kind:selectedKind,project,chemicalInput}:
        selectedKind==="hydrostatics"?{
          kind:selectedKind,project,entityId:selectedEntityId,
          fluidDensityKgM3:fluidDensity,
          immersionDepthM:Math.min(fluidDepth,selectedEntity?.dimensionsMeters[1]??0),
        }:{
          kind:selectedKind,project,entityId:selectedEntityId,
          forceConstantNPerA:actuatorConstant,thermal:actuatorHeatEnabled,
        };
      const response=await fetch("/api/world-lab/jobs",{
        method:"POST",credentials:"same-origin",
        headers:{"content-type":"application/json",
          "idempotency-key":crypto.randomUUID()},
        body:JSON.stringify(body),
      });
      const data=await response.json() as RemoteJobReply;
      if(!response.ok||!data.job)
        throw new Error(data.error||data.code||"Server calculation is unavailable.");
      setRemoteJob(data.job);
      setRemoteHistory(previous=>[{
        ...data.job!,result:null,
      },...previous.filter(job=>job.id!==data.job!.id)].slice(0,30));
    }catch(cause){
      setRemoteJob(null);
      setRemoteError(cause instanceof Error?cause.message:"Could not submit server calculation.");
    }finally{setRemoteBusy(false);}
  }
  async function loadRemoteHistory(){
    if(!remoteJobsEnabled||remoteHistoryBusy)return;
    setRemoteHistoryBusy(true);setRemoteError("");
    try{
      const response=await fetch("/api/world-lab/jobs",{
        credentials:"same-origin",cache:"no-store"});
      const data=await response.json() as RemoteJobReply;
      if(!response.ok||!Array.isArray(data.jobs))
        throw new Error(data.error||data.code||"Cannot access your cloud calculations.");
      setRemoteHistory(data.jobs);
    }catch(error){setRemoteError(error instanceof Error?error.message:
      "Cloud job history is not available.");}
    finally{setRemoteHistoryBusy(false);}
  }
  async function openRemoteHistoryJob(job:RemoteWorldLabJob){
    setRemoteError("");
    try{
      const response=await fetch("/api/world-lab/jobs/"+encodeURIComponent(job.id),{
        credentials:"same-origin",cache:"no-store"});
      const data=await response.json() as RemoteJobReply;
      if(!response.ok||!data.job)
        throw new Error(data.error||data.code||"Cloud evidence is unavailable.");
      setRemoteJob(data.job);
    }catch(error){setRemoteError(error instanceof Error?error.message:
      "Could not retrieve the selected calculation.");}
  }
  async function cancelRemoteJob(){
    if(!remoteJob||!remoteJobsEnabled)return;
    setRemoteError("");
    try{
      const response=await fetch("/api/world-lab/jobs/"+encodeURIComponent(remoteJob.id)+"/cancel",{
        method:"POST",credentials:"same-origin",
      });
      const data=await response.json() as RemoteJobReply;
      if(!response.ok||!data.job)throw new Error(data.error||data.code||"Cancellation failed.");
      setRemoteJob(data.job);
    }catch(cause){
      setRemoteError(cause instanceof Error?cause.message:"Cancellation could not be confirmed.");
    }
  }
  useEffect(()=>{
    const jobId=remoteJob?.id;
    if(!remoteJobsEnabled||!jobId)return;
    let disposed=false;
    let pending:ReturnType<typeof setTimeout>|undefined;
    const poll=async()=>{
      let retry=false;
      try{
        const response=await fetch("/api/world-lab/jobs/"+encodeURIComponent(jobId),{
          credentials:"same-origin",cache:"no-store",
        });
        const data=await response.json() as RemoteJobReply;
        if(!response.ok||!data.job)throw new Error(data.error||data.code||"Job status unavailable.");
        if(disposed)return;
        setRemoteJob(previous=>previous?.id===jobId?data.job!:previous);
        retry=data.job.status==="queued"||data.job.status==="running";
      }catch(cause){
        if(!disposed){
          setRemoteError(cause instanceof Error?cause.message:"Job status could not be retrieved.");
        }
      }
      if(!disposed&&retry)pending=setTimeout(()=>{void poll();},2000);
    };
    void poll();
    return ()=>{disposed=true;if(pending)clearTimeout(pending);};
  },[remoteJob?.id]);
  function simulateFluidMotion(){
    if(!project||!selectedEntity) { telemetry?.finish("failure", "WORLD_LAB_SELECTION_REQUIRED"); return; }
    setError("");
    try {
      const result=runFluidMotion(project,selectedEntity.id,{
        fluidDensityKgM3:fluidDensity,
        waterSurfaceHeightM:fluidSurfaceHeight,
        startingBottomHeightM:Math.max(0,selectedEntity.positionMeters[1]-
          selectedEntity.dimensionsMeters[1]/2),
        linearDragNsPerM:fluidDrag,
        gravityMps2:9.80665,durationSeconds:4,
      });
      setDropPlaying(false);setActuatorPlaying(false);
      setFluidMotionRun(result);setFluidMotionTime(0);setFluidMotionPlaying(true);
      setMessage("Calculated real time-dependent buoyancy and vertical motion for the assumed material; this is a bounded static-water model.");
      telemetry?.finish("success");
    }catch(cause){
      telemetry?.finish("failure", "WORLD_LAB_FLUID_MOTION_FAILED");
      setFluidMotionPlaying(false);setFluidMotionRun(null);
      setError(cause instanceof Error?cause.message:"Fluid trajectory exceeds this solver's limits.");
    }
  }
  function calculateChemicalReaction(){
    setError("");
    try{
      const run=runChemicalThermal(chemicalInput);
      setChemicalRun(run);setChemicalTime(0);setChemicalPlaying(true);
      setMessage("Calculated coupled chemical conversion and temperature from user-supplied assumptions; no real substance is identified.");
      telemetry?.finish("success");
    }catch(cause){
      telemetry?.finish("failure", "WORLD_LAB_CHEMICAL_THERMAL_FAILED");
      setChemicalPlaying(false);setChemicalRun(null);
      setError(cause instanceof Error?cause.message:"Unsupported chemical assumptions.");
    }
  }
  function runFluidTest(){
    if(!project||!selectedEntity) { telemetry?.finish("failure", "WORLD_LAB_SELECTION_REQUIRED"); return; }
    setError("");
    try {
      setFluidRun(calculateHydrostatics(project,selectedEntity.id,{
        fluidDensityKgM3:fluidDensity,gravityMps2:9.80665,
        immersionDepthM:Math.min(fluidDepth,selectedEntity.dimensionsMeters[1]),
      }));
      telemetry?.finish("success");
    }catch(cause){
      telemetry?.finish("failure", "WORLD_LAB_HYDROSTATICS_FAILED");
      setFluidRun(null);
      setError(cause instanceof Error?cause.message:"Fluid experiment is outside its limits.");
    }
  }
  function createCircuit(){
    if(!project || (project.networks?.length??0)>=12)return;
    mutateProject(p=>({...p,networks:[...(p.networks??[]),starterDcNetwork(crypto.randomUUID())]}));
    setMessage("Circuit added. Change the source and resistor, then calculate its connected current.");
  }
  function updateCircuitValue(componentId:string,value:number){
    if(!Number.isFinite(value))return;
    mutateProject(p=>({...p,networks:(p.networks??[]).map((net,index)=>index!==0?net:{
      ...net,components:net.components.map(c=>c.id!==componentId?c:
        c.kind==="dc-source"?{...c,voltageV:value}:
        c.kind==="resistor"?{...c,resistanceOhm:value}:c),
    })}));
  }
  function calculateCircuit(){
    if(!project?.networks?.[0]) { telemetry?.finish("failure", "WORLD_LAB_CIRCUIT_REQUIRED"); return; }
    setError("");
    try{setDcRun(solveDcNetwork(project.networks[0],project));telemetry?.finish("success");}
    catch(cause){telemetry?.finish("failure", "WORLD_LAB_CIRCUIT_FAILED");setDcRun(null);setError(cause instanceof Error?cause.message:"Cannot calculate this circuit.");}
  }
  function inventDevice(){
    if(!project?.networks?.[0] || !project.networks[0].components.some(c=>c.kind==="dc-source") ||
      !inventedDeviceName.trim() || !inventedDeviceAssumption.trim())return;
    mutateProject(p=>({...p,networks:(p.networks??[]).map((net,index)=>index!==0?net:{
      ...net,components:[...net.components,{id:crypto.randomUUID(),kind:"hypothetical-device" as const,
        name:inventedDeviceName.trim(),assumption:inventedDeviceAssumption.trim(),
        ...(inventedDeviceResistance.trim()?{assumedResistanceOhm:Number(inventedDeviceResistance)}:{}),
        positiveNodeId:net.components.find(c=>c.kind==="dc-source")?.positiveNodeId??net.groundNodeId,
        negativeNodeId:net.components.find(c=>c.kind==="dc-source")?.negativeNodeId??net.groundNodeId,
        evidence:"hypothetical-user-assumed" as const}],
    })}));
    setInventedDeviceName("");setInventedDeviceAssumption("");setInventedDeviceResistance("");
    setMessage(inventedDeviceResistance.trim()
      ?"Invented component connected using your assumed equivalent Ohmic resistance; the invention is not physically verified."
      :"Invented device connected without fabricated properties; enter an explicit model before solving.");
  }
  function addShape(shape: WorldLabEntity["shape"]) {
    if (!project || shapeCount >= 200) return;
    const item = newSolid(crypto.randomUUID(),shape,shapeCount);
    mutateProject(current=>({...current,entities:[...current.entities,item]}));
    setSelectedEntityId(item.id);
  }
  function editSelected(patch: Partial<WorldLabEntity>) {
    if (!selectedEntity) return;
    setDropPlaying(false);
    setDropRun(null);
    mutateProject(current=>({...current, entities:current.entities.map(e=>
      e.id===selectedEntity.id?{...e,...patch}:e)}));
  }
  function keepRemoteGravityEvidence(){
    const job=remoteJob;
    const current=projectForEdits.current;
    if(!job||job.status!=="succeeded"||!current||
      job.projectId!==current.id||job.projectRevision!==current.revision){
      setRemoteError("The previous cloud calculation is not for the open invention revision.");
      return;
    }
    try{
      const value=job.result;
      if(!value||typeof value!=="object"||Array.isArray(value)||
        !("kind" in value)||value.kind!=="newton-gravity"||
        !("outcome" in value)||!value.outcome||
        typeof value.outcome!=="object"||Array.isArray(value.outcome))
        throw new Error("This cloud job did not return a Newtonian trajectory.");
      // Parse as untrusted computation evidence before accepting a remote
      // record. Malformed or foreign project results cannot enter history.
      const record=newScientificEvidenceRecord(
        value.outcome as ScientificEvidenceResult,crypto.randomUUID(),
        new Date().toISOString());
      if(record.kind!=="newton-gravity"||record.projectId!==current.id||
        record.projectRevision!==current.revision)
        throw new Error("Cloud trajectory identity or model does not match.");
      keepScientificEvidence(record.result);
      setRemoteError("");
    }catch(cause){
      setRemoteError(cause instanceof Error?cause.message:
        "The cloud result cannot be imported as trusted local model evidence.");
    }
  }
  function keepScientificEvidence(result:ScientificEvidenceResult){
    const current=projectForEdits.current;
    if(!current||current.id!==result.projectId||
      current.revision!==result.projectRevision){
      setError("This calculation belongs to a different revision. Recompute before keeping it.");
      return;
    }
    try{
      if(scientificEvidence.length>=20)
        throw new Error("Scientific history holds 20 records. Export or discard one first.");
      const record=newScientificEvidenceRecord(result,crypto.randomUUID(),
        new Date().toISOString());
      setScientificEvidence(rows=>[...rows,record]);
      setWorkspaceDirty(true);
      setMessage("Scientific evidence added to this invention. Save on device or export "+
        "a complete archive to preserve it.");
    }catch(cause){
      setError(cause instanceof Error?cause.message:"This scientific result could not be kept.");
    }
  }
  async function discardScientificEvidence(record:ScientificEvidenceRecord){
    if(!project||record.projectId!==project.id)return;
    if(!window.confirm("Discard this recorded calculation? A downloaded evidence file "+
      "cannot be changed, but device history will lose the copy."))return;
    try{
      await deleteLocalWorldLabScientificEvidence(project.id,record.id);
      setScientificEvidence(rows=>rows.filter(row=>row.id!==record.id));
      setMessage("Removed the selected scientific record from this device.");
    }catch(cause){
      setError(cause instanceof Error?cause.message:
        "The selected scientific evidence could not be removed.");
    }
  }
  async function save() {
    if (!project) return;
    setError("");
    try {
      const saved=await putLocalWorldLabArchive(project,savedRevision,runs,scientificEvidence);
      setProject(saved);
      clearEditHistory();
      setSavedRevision(saved.revision);
      setWorkspaceDirty(false);
      setSavedProjects(await listLocalWorldLabProjects());
      try{
        await deleteLocalWorldLabDraft(saved.id);
        setRecoveryDrafts(items=>items.filter(item=>item.id!==saved.id));
        setRecoveryStatus("Project saved; temporary recovery draft cleared.");
      }catch{
        setRecoveryStatus("Project saved, but an older recovery draft could not be cleared.");
      }
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
          format:"env-world-lab-local", version:1,modelKind,mechanical,circuit,heat,
        }));
      } catch {
        // Project and scientific histories are in IndexedDB even if preferences storage is unavailable.
      }
      setMessage("Project, "+runs.length+" numerical runs and "+
        scientificEvidence.length+" additional scientific records saved together atomically.");
    } catch(cause) {
      setError(cause instanceof Error?cause.message:"Could not save this project. Export a JSON backup.");
    }
  }

  function exportCadGeometry(){
    const current=projectForEdits.current;
    if(!current)return;
    try{
      const json=serializeWorldLabCadExchange(current);
      downloadJson("world-lab-cad-"+current.id+".envcad.json",JSON.parse(json));
      setMessage("Supported CAD geometry and referenced material assumptions exported in metres (LOCAL_ENU).");
      setError("");
    }catch(cause){setError(cause instanceof Error?cause.message:"CAD geometry could not be exported.");}
  }
  async function importCadGeometry(file:File|undefined){
    if(!file)return;
    const current=projectForEdits.current;
    if(!current){telemetry?.finish("failure", "WORLD_LAB_PROJECT_REQUIRED");setError("Create or open an invention before importing CAD geometry.");return;}
    try{
      if(file.size>1024*1024)throw new Error("CAD geometry files must be 1 MB or smaller.");
      const exchange=parseWorldLabCadExchange(await file.text());
      const merged=mergeWorldLabCadExchange(current,exchange,()=>crypto.randomUUID());
      const importedCount=exchange.entities.length;
      mutateProject(()=>merged);
      setMessage("Imported "+importedCount+" supported CAD part(s). Existing scientific records and project settings were preserved.");
      setError("");
      telemetry?.finish("success");
    }catch(cause){telemetry?.finish("failure", "WORLD_LAB_CAD_IMPORT_FAILED");setError(cause instanceof Error?cause.message:"CAD geometry could not be imported.");}
  }
  async function exportCadGlb(){
    const current=projectForEdits.current,handles=sceneRef.current;
    if(!current||!handles){setError("Open the 3D workspace before exporting CAD geometry.");return;}
    const roots=current.entities.map(entity=>handles.addedShapes.get(entity.id)).filter((mesh):mesh is B.Mesh=>Boolean(mesh));
    if(!roots.length){setError("Add at least one supported solid before exporting a GLB model.");return;}
    try{
      const snapshot=current;
      const {GLTF2Export}=await import("babylonjs-serializers");
      const output=await GLTF2Export.GLBAsync(handles.scene,"world-lab-cad",{
        shouldExportNode:node=>roots.some(root=>node===root||node.isDescendantOf(root)),
      });
      if(projectForEdits.current?.id!==snapshot.id||
         projectForEdits.current?.revision!==snapshot.revision)
        throw new Error("The invention changed during export. Export again from the latest revision.");
      const blob=output.files["world-lab-cad.glb"];
      if(!(blob instanceof Blob))throw new Error("The 3D CAD model could not be generated.");
      if(blob.size>15*1024*1024)throw new Error("GLB geometry export exceeds the 15 MB limit.");
      const url=URL.createObjectURL(blob);
      try{
        const anchor=document.createElement("a");anchor.href=url;
        anchor.download="world-lab-cad-"+snapshot.id+".glb";
        document.body.appendChild(anchor);anchor.click();anchor.remove();
      }finally{window.setTimeout(()=>URL.revokeObjectURL(url),1000);}
      setMessage("Exported the authored 3D solids as a GLB model. Project settings and scientific evidence remain in the CAD JSON and complete archive exports.");
      setError("");
    }catch(cause){setError(cause instanceof Error?cause.message:"GLB geometry export failed.");}
  }

  function exportProject() {
    if (!project) return;
    try {
      downloadJson("the-world-lab-project.json",JSON.parse(serializeWorldLabProject(project)));
      setMessage("Portable project exported. Run history is a separate scientific result export.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Could not export this project.");}
  }
  function exportCompleteArchive(){
    if(!project)return;
    try{
      const json=serializeWorldLabArchive(project,runs,scientificEvidence);
      downloadJson("world-lab-complete-"+project.id+".json",JSON.parse(json));
      setMessage("Exported this portable project with its validated recorded numerical experiments.");
    }catch(cause){setError(cause instanceof Error?cause.message:
      "Complete archive could not be exported. Export project and individual runs.");}
  }
  async function importProject(file: File | undefined) {
    if (!file) return;
    setError("");setImportWarnings([]);
    try{
      if(file.size>WORLD_LAB_ARCHIVE_MAX_BYTES)
        throw new Error("Imported scientific archives must be no larger than 24 MB.");
      const json=await file.text();
      const data:unknown=JSON.parse(json);
      let imported:WorldLabProject;
      let importedRuns:LabRun[]=[];
      let importedEvidence:ScientificEvidenceRecord[]=[];
      let isCompleteArchive=false;
      let warnings:string[]=[];
      if(data && typeof data==="object" && "format" in data &&
        data.format==="env-world-lab-archive"){
        const archive=parseWorldLabArchive(json);
        imported=archive.project;
        importedRuns=archive.recordedRuns.map(entry=>entry.run);
        importedEvidence=[...archive.scientificEvidence];
        isCompleteArchive=true;
        if(savedProjects.some(saved=>saved.id===imported.id))
          throw new Error("This archive's project ID already exists on this device. "+
            "Export the existing project before importing this preserved scientific history.");
      }else if(data && typeof data==="object" && "format" in data && data.format==="env-3d-game"){
        if(file.size>1024*1024)throw new Error("Legacy imports must be 1 MB or smaller.");
        const report=importLegacyGameScene(data,crypto.randomUUID(),new Date().toISOString());
        imported=report.project;
        warnings=report.warnings;
      }else {
        if(file.size>1024*1024)throw new Error("Project imports must be 1 MB or smaller.");
        imported=readWorldLabProjectJson(json);
      }
      if((workspaceDirty || (savedRevision === null && runs.length > 0)) &&
         !window.confirm("Discard unsaved local edits or recorded experiments and import a different project?")) { telemetry?.finish("cancelled"); return; }
      restoreRunsEpoch.current++;
      const now=new Date().toISOString();
      setProject(parseWorldLabProject({...imported,
        id:isCompleteArchive?imported.id:crypto.randomUUID(),
        title:imported.title,
        revision:isCompleteArchive?imported.revision:0,
        createdAt:isCompleteArchive?imported.createdAt:now,
        updatedAt:isCompleteArchive?imported.updatedAt:now}));
      clearEditHistory();
      setSavedRevision(null);
      setWorkspaceDirty(true);
      setSelectedEntityId("");
      setRuns(importedRuns);setScientificEvidence(importedEvidence);
      setRunId(importedRuns[0]?.id??"");
      setComparisonRunId("");setPlaying(false);setTimeSeconds(0);
      setImportWarnings(warnings);
      setMessage(isCompleteArchive?
        "Imported the complete invention, original revision and scientific history. Save locally to preserve all evidence on this device.":
        "Imported a local project copy. Save it to keep it on this device.");
      telemetry?.finish("success");
    }catch(cause){telemetry?.finish("failure", "WORLD_LAB_PROJECT_IMPORT_FAILED");setError(cause instanceof Error?cause.message:"This file could not be imported.");}
  }
  function openSavedProject(id:string){
    const saved=savedProjects.find(p=>p.id===id);
    if(!saved)return;
    if((workspaceDirty || (savedRevision === null && runs.length > 0)) &&
       !window.confirm("Discard unsaved local edits or recorded experiments and open another project?"))return;
    setProject(saved);clearEditHistory();setSavedRevision(saved.revision);setWorkspaceDirty(false);
    setSelectedEntityId("");setRuns([]);setScientificEvidence([]);
    setRunId("");setComparisonRunId("");setPlaying(false);setTimeSeconds(0);
    restoreRunsForProject(saved.id);
    setMessage("Opened saved project "+saved.title+".");
  }
  function newProject(){
    if((workspaceDirty || (savedRevision === null && runs.length > 0)) &&
       !window.confirm("Discard unsaved local edits or recorded experiments and create a new project?"))return;
    restoreRunsEpoch.current++;
    setProject(blankWorldLabProject(crypto.randomUUID(),new Date().toISOString()));
    clearEditHistory();
    setSavedRevision(null);setWorkspaceDirty(false);setSelectedEntityId("");
    setRuns([]);setScientificEvidence([]);setRunId("");setComparisonRunId("");
    setPlaying(false);setTimeSeconds(0);
    setMessage("New local World Lab project created.");
  }
  function restoreRecoveryDraft(draft:WorldLabDraft){
    if(workspaceDirty&&!window.confirm(
      "Replace current unsaved edits with this cached draft? Export them first if needed."))return;
    try{
      const restored=parseWorldLabProject(draft.project);
      if(restored.id!==draft.id)throw new Error("Recovery draft project identity mismatch.");
      restoreRunsEpoch.current++;
      setProject(restored);clearEditHistory();
      setSavedRevision(draft.baseSavedRevision);
      setWorkspaceDirty(true);setSelectedEntityId("");
      setRuns([...(draft.runs??[])]);setScientificEvidence([...(draft.scientificEvidence??[])]);
      setRunId(draft.runs?.at(-1)?.id??"");
      setComparisonRunId("");setPlaying(false);setTimeSeconds(0);
      if(draft.runs===undefined&&draft.scientificEvidence===undefined&&
        draft.baseSavedRevision!==null)restoreRunsForProject(restored.id);
      setMessage("Recovered the unsaved invention and "+
        (draft.runs?.length??0)+" numerical and "+
        (draft.scientificEvidence?.length??0)+" scientific records. "+
        "Save or export to preserve this draft.");
    }catch(error){setError(error instanceof Error?error.message:"Recovery draft is invalid.");}
  }
  async function discardRecoveryDraft(draft:WorldLabDraft){
    if(!window.confirm("Permanently discard this cached draft? Saved projects will not be deleted."))return;
    try{
      await deleteLocalWorldLabDraft(draft.id);
      setRecoveryDrafts(items=>items.filter(item=>item.id!==draft.id));
      setRecoveryStatus("Selected temporary recovery draft discarded.");
    }catch(error){setRecoveryStatus(error instanceof Error?error.message:
      "Could not remove the recovery draft.");}
  }
  async function deleteSelectedRun() {
    if(!project || !currentRun)return;
    if(!window.confirm("Delete this recorded experiment from local history? Export its JSON first if you want a backup."))return;
    try {
      if(savedRevision!==null)await deleteLocalWorldLabRun(project.id,currentRun.id);
      setRuns(previous=>previous.filter(item=>item.id!==currentRun.id));
      setRunId("");
      setComparisonRunId("");
      setPlaying(false);setTimeSeconds(0);
      setMessage("Deleted the selected local experiment. Other saved runs were not changed.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Could not delete the local experiment.");}
  }
  function addMaterial() {
    try {
      const k=thermalConductivity.trim()===""?null:Number(thermalConductivity);
      const cp=specificHeat.trim()===""?null:Number(specificHeat);
      if(k!==null&&(!Number.isFinite(k)||k<1e-6||k>1e6))
        throw new Error("Assumed conductivity must be 0.000001–1,000,000 W/(m·K).");
      if(cp!==null&&(!Number.isFinite(cp)||cp<0.01||cp>1e7))
        throw new Error("Assumed heat capacity must be 0.01–10,000,000 J/(kg·K).");
      const proposed = validateNovelMaterial({
        name: materialName.trim(), densityKgM3: density.trim() === "" ? null : Number(density),
        youngModulusPa: youngModulus.trim() === "" ? null : Number(youngModulus),
        provenance: "hypothetical-user-assumed",
      });
      if(editingMaterialId){
        mutateProject(current=>reviseWorldLabMaterial(current,editingMaterialId,{
          name:proposed.name,densityKgM3:proposed.densityKgM3,
          youngModulusPa:proposed.youngModulusPa,
          thermalConductivityWPerMK:k,specificHeatJPerKgK:cp,
        }));
        setMessage("Invented material assumptions revised; older simulated results are invalidated.");
      }else{
        mutateProject(current=>({...current,materials:[...current.materials,{
          id:crypto.randomUUID(),name:proposed.name,
          densityKgM3:proposed.densityKgM3,youngModulusPa:proposed.youngModulusPa,
          thermalConductivityWPerMK:k,specificHeatJPerKgK:cp,
          evidence:proposed.provenance,
        }]}));
        setMessage("Hypothetical material saved. Density and Young's modulus can drive bounded physics.");
      }
      setEditingMaterialId(null);
      setMaterialName("");setDensity("");setYoungModulus("");
      setThermalConductivity("");setSpecificHeat("");
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Invalid material proposal.");
    }
  }
  const inputLabel = "w-full rounded-lg border border-border bg-bg px-3 py-2 text-fg";
  const buttonClass = "rounded-lg border border-border px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2";
  return (
    <div ref={studioRef} className="wl-studio" data-open={studioPanel?"true":"false"} role="region" aria-label="The World Lab">
      <h1 className="sr-only">The World Lab</h1>
      <div className="wl-stage">
        <canvas ref={canvasRef} className="wl-canvas"
          aria-label="Interactive 3D illustrative environment. Touch or drag to look around; use WASD or arrow keys to move."
          tabIndex={0} />
        <WorldLabFieldOverlay layer={activeFieldLayer} timeSeconds={timeSeconds} visible={fieldOverlayEnabled&&!inspectionUiHidden}
          vectorPlane={fieldVectorPlane} vectorSliceIndex={fieldVectorSliceIndex} tensorComponent={fieldTensorComponent}/>
        {graphicsError && (
          <div role="alert" className="absolute inset-0 flex items-center justify-center bg-bg p-4 text-center text-sm">
            3D unavailable: {graphicsError}.
          </div>
        )}
      </div>
      <div className="wl-hud-top">
        <StudioBack/>
        {showInspectionLabels&&!inspectionUiHidden&&<p className="wl-chip">
          {illustrativeLayerForDepth(observerDepth)} · {observerDepth.toFixed(1)} m below surface · {observerRange.toFixed(1)} m view scale · illustrative, not mapped
        </p>}
      </div>
      <div className="wl-hud-bottom">
        <div className="wl-pad" role="group" aria-label="Look around">
          <StudioHoldButton label="Look up" onStep={()=>lookBy(0,-2.2)}><ChevronUp aria-hidden="true" size={22}/></StudioHoldButton>
          <StudioHoldButton label="Look left" onStep={()=>lookBy(-2.8,0)}><ChevronLeft aria-hidden="true" size={22}/></StudioHoldButton>
          <StudioHoldButton label="Look right" onStep={()=>lookBy(2.8,0)}><ChevronRight aria-hidden="true" size={22}/></StudioHoldButton>
          <StudioHoldButton label="Look down" onStep={()=>lookBy(0,2.2)}><ChevronDown aria-hidden="true" size={22}/></StudioHoldButton>
          <StudioHoldButton label="Level horizon" once onStep={levelHorizon}><Crosshair aria-hidden="true" size={20}/></StudioHoldButton>
        </div>
        <div className="wl-compass" role="status" aria-label="Heading">
          {String(Math.round(lookState.heading)%360).padStart(3,"0")}°
        </div>
        <div className="wl-pad wl-pad--move" role="group" aria-label="Move">
          <StudioHoldButton label="Step forward" onStep={()=>walkBy(1)}><ArrowUp aria-hidden="true" size={22}/></StudioHoldButton>
          <StudioHoldButton label="Step back" onStep={()=>walkBy(-1)}><ArrowDown aria-hidden="true" size={22}/></StudioHoldButton>
        </div>
      </div>
      <StudioRail open={!!studioPanel} active={studioPanel} onSelect={setStudioPanel}/>
      <StudioDrawer open={!!studioPanel} onClose={()=>setStudioPanel(null)}>
        <StudioGroup id="project">
          <div className="wl-toolbar" role="toolbar" aria-label="Project">
            <button type="button" className="wl-tool" aria-label="New project" title="New project" onClick={newProject}><FilePlus2 aria-hidden="true" size={20}/></button>
            <button type="button" className="wl-tool" aria-label="Save on device" title="Save on device" onClick={() => void save()} disabled={!project}><Save aria-hidden="true" size={20}/></button>
            <button type="button" className="wl-tool" aria-label="Export project" title="Export project" onClick={exportProject} disabled={!project}><Download aria-hidden="true" size={20}/></button>
            <button type="button" className="wl-tool" aria-label="Export CAD JSON" title="Export CAD JSON" onClick={exportCadGeometry} disabled={!project||!project.entities.length}><Braces aria-hidden="true" size={20}/></button>
            <button type="button" className="wl-tool" aria-label="Export GLB" title="Export GLB" onClick={()=>void exportCadGlb()} disabled={!project||!project.entities.length}><Box aria-hidden="true" size={20}/></button>
            <button type="button" className="wl-tool" aria-label="Export complete archive" title="Export complete archive" onClick={exportCompleteArchive} disabled={!project}><Archive aria-hidden="true" size={20}/></button>
            <input ref={importInput} className="sr-only" type="file" accept=".json,application/json"
                      aria-label="Import World Lab or legacy 3D project" onChange={event=>{
                        void importProject(event.target.files?.[0]);event.target.value="";
                      }}/>
            <button type="button" className="wl-tool" aria-label="Import JSON" title="Import JSON" onClick={()=>importInput.current?.click()}><Upload aria-hidden="true" size={20}/></button>
            <input ref={cadImportInput} className="sr-only" type="file" accept=".envcad.json,.json,application/json"
                      aria-label="Import enV CAD geometry" onChange={event=>{
                        void importCadGeometry(event.target.files?.[0]);event.target.value="";
                      }}/>
            <button type="button" className="wl-tool" aria-label="Import CAD JSON" title="Import CAD JSON" onClick={()=>cadImportInput.current?.click()}><FileUp aria-hidden="true" size={20}/></button>
          </div>
                {project && (
                  <div className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-border p-3">
                    <label className="min-w-[200px] flex-1 text-sm">Project name
                      <input className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2"
                        value={project.title} maxLength={120}
                        onChange={event=>mutateProject(current=>({...current,title:event.target.value}))}/>
                    </label>
                    <label className="min-w-[180px] text-sm">Saved local projects
                      <select className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2"
                        value={savedProjects.some(p=>p.id===project.id)?project.id:""}
                        onChange={event=>openSavedProject(event.target.value)}>
                        <option value="">Unsaved / imported copy</option>
                        {savedProjects.map(item=><option key={item.id} value={item.id}>{item.title} (rev {item.revision})</option>)}
                      </select>
                    </label>
                    <p role="status" className="text-xs text-muted-foreground">{workspaceDirty?"Unsaved project changes":"Local-only workspace"}</p>
                    {importWarnings.length>0 && <details className="w-full text-xs">
                      <summary>Legacy import notices ({importWarnings.length})</summary>
                      <ul className="list-disc pl-5">{importWarnings.map((x,i)=><li key={i}>{x}</li>)}</ul>
                    </details>}
                  </div>
                )}
                {recoveryDrafts.length>0&&
                  <section className="mb-3 rounded-xl border border-border p-3"
                    aria-label="Unsaved invention recovery">
                    <h3 className="text-sm font-semibold">Recover unfinished inventions</h3>
                    <StudioNote>
                      Browser-cached drafts are separate from saved projects.
                      Recovery only happens when you choose it; saving commits the recovered project.
                    </StudioNote>
                    {recoveryDrafts.map(draft=>
                      <div key={draft.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span>{draft.project.title} · cached {new Date(draft.savedAt).toLocaleString()}</span>
                        <div className="flex gap-2">
                          <button className={buttonClass} type="button"
                            onClick={()=>restoreRecoveryDraft(draft)}>Restore draft</button>
                          <button className={buttonClass} type="button"
                            onClick={()=>{void discardRecoveryDraft(draft);}}>Discard cache</button>
                        </div>
                      </div>)}
                  </section>}
                {recoveryStatus&&<p role="status" className="mb-2 text-xs">{recoveryStatus}</p>}
                {cloudBackupsEnabled && <section className="mb-3 rounded-xl border border-border p-3"
                  aria-label="Authenticated project backups">
                  <h3 className="text-sm font-semibold">Cloud backup</h3>
                  <StudioNote>
                    Cloud backup is separate from local saving. Updates require a matching
                    cloud revision; downloads never silently overwrite your workspace.
                    The latest 20 saved cloud revisions are retained for explicit export.
                  </StudioNote>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button className={buttonClass} type="button" disabled={cloudBusy}
                      onClick={()=>{void loadAccountBackups();}}>Show my backups</button>
                    <button className={buttonClass} type="button" disabled={cloudBusy||!project}
                      onClick={()=>{void saveAccountBackup();}}>
                      {cloudBusy?"Working…":"Back up open project"}
                    </button>
                  </div>
                  {cloudError&&<p role="alert" className="mt-2 text-xs">{cloudError}</p>}
                  {cloudStatus&&<p role="status" className="mt-2 text-xs">{cloudStatus}</p>}
                  {cloudBackups.map(backup=><div key={backup.projectId}
                    className="mt-2 rounded-lg border border-border p-2 text-xs">
                    <p className="font-medium">{backup.title}</p>
                    <p>Project version {backup.projectRevision} · Backup version {backup.serverRevision}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className={buttonClass}
                        disabled={cloudBusy}
                        onClick={()=>{void downloadAccountBackup(backup.projectId);}}>
                        Download JSON safely
                      </button>
                      <button type="button" className={buttonClass} disabled={cloudBusy}
                        onClick={()=>{void saveCloudBackupAsDeviceCopy(backup.projectId);}}>
                        Save new device copy
                      </button>
                      <button type="button" className={buttonClass} disabled={cloudBusy}
                        onClick={()=>{void loadAccountBackupVersions(backup.projectId);}}>
                        View history
                      </button>
                      <button type="button" className={buttonClass} disabled={cloudBusy}
                        onClick={()=>{void loadAccountScience(backup.projectId);}}>
                        Account scientific records
                      </button>
                      {project?.id===backup.projectId&&scientificEvidence.length>0&&
                        <button type="button" className={buttonClass} disabled={cloudBusy}
                          onClick={()=>{void uploadAccountScience(
                            backup.projectId,backup.projectRevision);}}>
                          Upload saved scientific evidence
                        </button>}
                      <button type="button" className={buttonClass} disabled={cloudBusy}
                        onClick={()=>{void deleteAccountBackup(backup.projectId,backup.serverRevision);}}>
                        Delete cloud copy
                      </button>
                      {project?.id===backup.projectId&&
                        <button type="button" className={buttonClass} disabled={cloudBusy}
                          onClick={()=>{
                            setCloudRevisionTokens(x=>({...x,
                              [backup.projectId]:backup.serverRevision}));
                            setCloudStatus("Prepared a conditional update from this open local design. Saving will still reject changes made on another device.");
                          }}>
                          Prepare update to this version
                        </button>}
                    </div>
                    {cloudScienceFor===backup.projectId&&
                      <div className="mt-2 space-y-2" aria-label={"Account scientific records for "+backup.title}>
                        {(cloudScience[backup.projectId]??[]).length===0&&
                          <p>No account scientific evidence is stored for this invention.</p>}
                        {(cloudScience[backup.projectId]??[]).map(record=>
                          <div key={record.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded border border-border p-2">
                            <span>{record.kind} · revision {record.projectRevision}</span>
                            <button type="button" className={buttonClass} disabled={cloudBusy}
                              onClick={()=>{void getAccountScienceRecord(backup.projectId,record.id);}}>
                              Download evidence
                            </button>
                            {project?.id===backup.projectId&&savedRevision!==null&&
                              <button type="button" className={buttonClass} disabled={cloudBusy}
                                onClick={()=>{void getAccountScienceRecord(
                                  backup.projectId,record.id,true);}}>
                                Keep on this device
                              </button>}
                            <button type="button" className={buttonClass} disabled={cloudBusy}
                              onClick={()=>{void removeAccountScience(backup.projectId,record.id);}}>
                              Delete account copy
                            </button>
                          </div>)}
                      </div>}
                    {cloudHistoryFor===backup.projectId&&
                      <div className="mt-2 space-y-2" aria-label={"Backup history for "+backup.title}>
                        {!(cloudVersions[backup.projectId]?.length)&&
                          <p>No saved versions are available.</p>}
                        {(cloudVersions[backup.projectId]??[]).map(version=>
                          <div key={version.serverRevision}
                            className="flex flex-wrap items-center justify-between gap-2 rounded border border-border p-2">
                            <span>Backup #{version.serverRevision} · Project revision {version.projectRevision}</span>
                            <button type="button" className={buttonClass} disabled={cloudBusy}
                              onClick={()=>{void downloadAccountBackupVersion(
                                backup.projectId,version.serverRevision);}}>
                              Download snapshot
                            </button>
                            <button type="button" className={buttonClass} disabled={cloudBusy}
                              onClick={()=>{void saveCloudBackupAsDeviceCopy(
                                backup.projectId,version.serverRevision);}}>
                              Save local copy
                            </button>
                          </div>)}
                      </div>}
                  </div>)}
                </section>}
                {remoteJobsEnabled && <section className="mb-3 rounded-xl border border-border p-3"
                  aria-label="Authenticated remote World Lab calculations">
                  <h3 className="text-sm font-semibold">Science worker</h3>
                  <StudioNote>
                    Advanced account-owned calculations. Only supported bounded models are submitted;
                    your locally saved projects remain available offline.
                  </StudioNote>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <select className={inputLabel} value={remoteKind}
                      aria-label="Remote calculation type"
                      onChange={e=>{setRemoteKind(e.target.value as typeof remoteKind);setRemoteJob(null);setRemoteError("");}}>
                      <option value="hydrostatics">Floating and buoyancy</option>
                      <option value="dc-network">Connected DC circuit</option>
                      <option value="wired-motor">Circuit-powered lifting machine</option>
                      <option value="chemical-thermal">Hypothetical chemical heating</option>
                      <option value="multi-sphere">3D moving sphere contacts</option>
                      <option value="exhaustive-logic">Full invented digital truth-table check</option>
                      <option value="chemical-sweep">Chemical model: 25 assumption combinations</option>
                      <option value="structural-sweep">Structural beam: 25 material/load combinations</option>
                      <option value="newton-gravity">Newtonian multi-body gravity</option>
                    </select>
                    <button type="button" className={buttonClass} disabled={remoteBusy||!project||
                        (remoteKind!=="dc-network"&&remoteKind!=="chemical-thermal"&&remoteKind!=="multi-sphere"&&remoteKind!=="exhaustive-logic"&&remoteKind!=="chemical-sweep"&&
                          remoteKind!=="newton-gravity"&&!selectedEntity)||
                        (remoteKind==="exhaustive-logic"&&
                          ((project?.digitalNetworks?.[0]?.inputs.length??0)<9))||
                        (remoteKind==="newton-gravity"&&groupSpheres.length<2)||
                        (remoteKind==="multi-sphere"&&(groupSpheres.length<2||groupSpheres.length>12))||
                        (remoteKind!=="hydrostatics"&&remoteKind!=="multi-sphere"&&remoteKind!=="chemical-thermal"&&remoteKind!=="exhaustive-logic"&&remoteKind!=="chemical-sweep"&&
                          remoteKind!=="newton-gravity"&&!project?.networks?.[0])}
                      onClick={()=>{void submitRemoteJob();}}>
                      {remoteBusy?"Submitting calculation…":"Submit authenticated job"}
                    </button>
                    {remoteJob&&(remoteJob.status==="queued"||remoteJob.status==="running")&&
                      <button type="button" className={buttonClass}
                        onClick={()=>{void cancelRemoteJob();}}>Cancel job</button>}
                  </div>
                  <div className="mt-2">
                    <button type="button" className={buttonClass} disabled={remoteHistoryBusy}
                      onClick={()=>{void loadRemoteHistory();}}>
                      {remoteHistoryBusy?"Loading jobs…":"My recent cloud calculations"}
                    </button>
                    {remoteHistory.length>0&&
                      <div className="mt-2 max-h-52 space-y-2 overflow-y-auto"
                        aria-label="Previous authenticated scientific calculations">
                        {remoteHistory.map(job=>
                          <div key={job.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span>{job.kind} · {job.status} · project revision {job.projectRevision}</span>
                            <button type="button" className={buttonClass}
                              onClick={()=>{void openRemoteHistoryJob(job);}}>
                              Open evidence
                            </button>
                          </div>)}
                      </div>}
                  </div>
                  {remoteError&&<p role="alert" className="mt-2 text-xs">{remoteError}</p>}
                  {remoteJob&&
                    <div role="status" aria-live="polite" className="mt-2 text-xs">
                      <p>Job {remoteJob.id}: {remoteJob.status}</p>
                      {(remoteJob.projectId!==project?.id||
                        remoteJob.projectRevision!==project?.revision)&&
                        <StudioNote>
                          This is evidence for a different or earlier project snapshot
                          ({remoteJob.projectId}, revision {remoteJob.projectRevision}).
                          It is available for export only and is not applied to this invention.
                        </StudioNote>}
                      {remoteJob.errorCode&&<p>Solver status: {remoteJob.errorCode}</p>}
                      {remoteJob.status==="succeeded"&&remoteJob.result!==null&&
                        <div className="flex flex-wrap gap-2">
                          <button type="button" className={buttonClass} onClick={()=>
                            downloadJson("world-lab-owned-computation-evidence.json",remoteJob.result)}>
                            Export authenticated calculation evidence
                          </button>
                          {remoteJob.kind==="newton-gravity"&&
                            remoteJob.projectId===project?.id&&
                            remoteJob.projectRevision===project?.revision&&
                            <button type="button" className={buttonClass}
                              onClick={keepRemoteGravityEvidence}>
                              Keep remote gravity trajectory with invention
                            </button>}
                        </div>}
                    </div>}
                </section>}
        </StudioGroup>
        <StudioGroup id="build">
                    <section className="mt-3 rounded-lg border border-border p-3" aria-label="Build interconnected visual assemblies">
                      <h3 className="text-sm font-semibold">Assemblies</h3>
                      <StudioNote>
                        Group two created solids and move them together. This links their layout,
                        but does not invent a physical joint or certified rigidity.
                      </StudioNote>
                      {selectedEntity&&<div className="mt-2 grid grid-cols-2 gap-2">
                        <label className="text-xs">Assembly name
                          <input className={inputLabel} maxLength={120}
                            aria-label="Assembly name" value={assemblyName}
                            onChange={e=>setAssemblyName(e.target.value)}/>
                        </label>
                        <label className="text-xs">Second part
                          <select className={inputLabel} aria-label="Assembly second solid"
                            value={assemblySecondId}
                            onChange={e=>setAssemblySecondId(e.target.value)}>
                            <option value="">Choose another solid</option>
                            {project?.entities.filter(e=>e.id!==selectedEntity.id &&
                              !(project?.assemblies??[]).some(a=>a.entityIds.includes(e.id))).map(e=>
                                <option key={e.id} value={e.id}>{e.name}</option>)}
                          </select>
                        </label>
                        <button className={buttonClass} type="button"
                          disabled={!assemblyName.trim()||!assemblySecondId||
                            (project?.assemblies?.length??0)>=50||
                            (project?.assemblies??[]).some(a=>a.entityIds.includes(selectedEntity.id))}
                          onClick={()=>mutateProject(p=>createWorldLabAssembly(p,crypto.randomUUID(),
                            assemblyName,[selectedEntity.id,assemblySecondId]))}>
                          Connect these visual parts
                        </button>
                      </div>}
                      {project?.assemblies?.map(a=>{
                        const details=summarizeWorldLabAssembly(project,a.id);
                        return <div key={a.id} className="mt-2 rounded border border-border p-2 text-xs">
                          <p className="font-medium">{a.name} · {details.count} solids</p>
                          <p>Combined shape volumes: {details.volumeM3.toFixed(4)} m³</p>
                          <p>Assumed combined mass: {details.assumedMassKg===null?"Unknown":
                            details.assumedMassKg.toFixed(3)+" kg"}</p>
                          <StudioNote>{details.validity}</StudioNote>
                          <div className="mt-2 flex flex-wrap items-center gap-1">
                            {(["X","Y","Z"] as const).map((axis,index)=><span key={axis}
                              className="flex flex-wrap items-center gap-1">
                              <button type="button" className={buttonClass}
                                aria-label={"Move "+a.name+" negative "+axis}
                                onClick={()=>mutateProject(p=>moveWorldLabAssembly(p,a.id,
                                  ([0,1,2] as const).map(i=>i===index?-assemblyStep:0) as [number,number,number]))}>
                                −{axis}
                              </button>
                              <button type="button" className={buttonClass}
                                aria-label={"Move "+a.name+" positive "+axis}
                                onClick={()=>mutateProject(p=>moveWorldLabAssembly(p,a.id,
                                  ([0,1,2] as const).map(i=>i===index?assemblyStep:0) as [number,number,number]))}>
                                +{axis}
                              </button>
                            </span>)}
                            <button type="button" className={buttonClass}
                              onClick={()=>mutateProject(p=>ungroupWorldLabAssembly(p,a.id))}>
                              Disconnect group
                            </button>
                          </div>
                        </div>;
                      })}
                      <label className="mt-2 block text-xs">Group movement increment (m)
                        <select className={inputLabel} aria-label="Assembly movement increment"
                          value={assemblyStep} onChange={e=>setAssemblyStep(Number(e.target.value))}>
                          <option value={0.1}>0.1</option><option value={0.5}>0.5</option>
                          <option value={1}>1</option><option value={5}>5</option>
                        </select>
                      </label>
                    </section>
                    <WorldLabCadPanel project={project} selectedEntityId={selectedEntityId} onChange={mutateProject}/>
                    <WorldLabGeoreferencePanel project={project} selectedEntityId={selectedEntityId} onChange={mutateProject}/>
                      <WorldLabReferenceLayersPanel/>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className={buttonClass} aria-expanded={seeInside}
                        onClick={() => updateInspectionView({mode:seeInside?"normal":"transparent"})}>See Inside</button>
                      <button type="button" className={buttonClass} onClick={() => zoomView(1)}
                        aria-label="Zoom in">Zoom in</button>
                      <button type="button" className={buttonClass} onClick={() => zoomView(-1)}
                        aria-label="Zoom out">Zoom out</button>
                      <button type="button" className={buttonClass} onClick={saveObserverViewpoint}>Save viewpoint</button>
                      <button type="button" className={buttonClass} onClick={restoreObserverViewpoint}>Restore viewpoint</button>
                      <button type="button" className={buttonClass} onClick={returnObserverToSurface}>Return to surface</button>
                      <button type="button" className={buttonClass} disabled={!project || shapeCount >= 200}
                        onClick={() => addShape("box")}>Add cube</button>
                      <button type="button" className={buttonClass} disabled={!project || shapeCount >= 200}
                        onClick={() => addShape("sphere")}>Add sphere</button>
                      <button type="button" className={buttonClass} disabled={!project || shapeCount >= 200}
                        onClick={() => addShape("cylinder")}>Add cylinder</button>
                      <button type="button" className={buttonClass} disabled={!selectedEntity}
                        onClick={() => {if(selectedEntity)mutateProject(p=>({...p,
                          entities:p.entities.filter(e=>e.id!==selectedEntity.id),
                          assemblies:(p.assemblies??[]).map(a=>({...a,entityIds:a.entityIds.filter(id=>
                            id!==selectedEntity.id)})).filter(a=>a.entityIds.length>=2),
                        }));
                          setSelectedEntityId("");}}>Remove selected</button>
                        <button type="button" className={buttonClass} disabled={!canUndo}
                          aria-label="Undo World Lab edit" onClick={()=>travelEdit("undo")}>Undo</button>
                        <button type="button" className={buttonClass} disabled={!canRedo}
                          aria-label="Redo World Lab edit" onClick={()=>travelEdit("redo")}>Redo</button>
                    </div>
                    <WorldLabInspectionPanel mode={inspectionMode}
                      onModeChange={mode=>updateInspectionView({mode})}
                      opacity={opacity} onOpacityChange={value=>updateInspectionView({opacity:value})}
                      axis={cutawayAxis} onAxisChange={axis=>updateInspectionView({axis,normal:axis==="x"?[1,0,0]:axis==="y"?[0,1,0]:[0,0,1]})}
                      normal={cutawayNormal} onNormalChange={normal=>updateInspectionView({normal})}
                      cutawayFraction={cutawayFraction} onCutawayFractionChange={value=>updateInspectionView({cutawayFraction:value})}
                      explosionDistanceM={explosionDistanceM} onExplosionDistanceChange={value=>updateInspectionView({explosionDistanceM:value})}
                      selected={selectedEntity??null} hasAssembly={!!project?.assemblies?.some(a=>a.entityIds.includes(selectedEntityId))}
                      onSelectedOpacityChange={value=>{if(selectedEntity)editSelected({opacity:value});}}
                      onZoomSelected={focusSelected} onReset={()=>{
                        updateInspectionView({mode:"normal",opacity:55,axis:"x",normal:[1,0,0],cutawayFraction:0,explosionDistanceM:1});
                        setFieldOverlayEnabled(false);setInspectionUiHidden(false);setShowInspectionLabels(true);
                      }}
                      canUndoView={inspectionHistory.current.past.length>0}
                      canRedoView={inspectionHistory.current.future.length>0}
                      onUndoView={()=>travelInspectionView("undo")} onRedoView={()=>travelInspectionView("redo")}
                      showLabels={showInspectionLabels} onShowLabelsChange={setShowInspectionLabels}
                      uiHidden={inspectionUiHidden} onUiHiddenChange={setInspectionUiHidden}/>
                    <WorldLabFieldPanel layers={fieldLayers} selectedId={fieldLayerId}
                      onSelect={setFieldLayerId} timeSeconds={timeSeconds}
                      overlayEnabled={fieldOverlayEnabled} onOverlayChange={setFieldOverlayEnabled}
                      vectorPlane={fieldVectorPlane} onVectorPlaneChange={setFieldVectorPlane}
                      vectorSliceIndex={fieldVectorSliceIndex} onVectorSliceIndexChange={setFieldVectorSliceIndex}
                      tensorComponent={fieldTensorComponent} onTensorComponentChange={setFieldTensorComponent}/>
                    <StudioNote>
                      Drag to look around; keyboard W/A/S/D or arrows to move. Tap a shape to inspect it.
                      Added solids are visual geometry with analytic volume. Without material density, mass is unknown;
                      an assigned density can be used as an assumed mass in the spring model.
                      Shape geometry is not a collision or deformation simulation.
                    </StudioNote>
                    <div className="mt-3 rounded-xl border border-border p-3">
                      <h2 className="text-base font-medium">Shapes</h2>
                      <label className="mt-2 block text-sm">Select a shape
                        <select className="mt-1 w-full rounded border border-border bg-bg p-2"
                          value={selectedEntityId} onChange={event=>setSelectedEntityId(event.target.value)}>
                          <option value="">None selected</option>
                          {project?.entities.map(entity=><option key={entity.id} value={entity.id}>{entity.name}</option>)}
                        </select>
                      </label>
                      {selectedEntity && selectedQuantities && (
                        <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                          <label>Object name
                            <input className={inputLabel} value={selectedEntity.name}
                              onChange={event=>editSelected({name:event.target.value})}/>
                          </label>
                          <label>Color
                            <input className="mt-1 h-10 w-full" type="color" value={selectedEntity.color}
                              onChange={event=>editSelected({color:event.target.value})}/>
                          </label>
                          <div className="sm:col-span-2 grid grid-cols-3 gap-2" aria-label="Solid dimensions in metres">
                            {(selectedEntity.shape === "box" ? ([0,1,2] as const) :
                              selectedEntity.shape === "cylinder" ? ([0,1] as const) : ([0] as const)).map(axis=>(
                              <label key={axis} className="text-xs">
                                {selectedEntity.shape === "sphere" ? "Diameter" :
                                  selectedEntity.shape === "cylinder" ? (axis === 0 ? "Diameter" : "Height") :
                                  "Size "+["X","Y","Z"][axis]} (m)
                                <input className={inputLabel} aria-label={selectedEntity.shape === "box"
                                  ? "Size "+["X","Y","Z"][axis]+" (m)" :
                                  selectedEntity.shape === "sphere" ? "Diameter (m)" :
                                  (axis === 0 ? "Diameter (m)" : "Height (m)")}
                                  type="number" min="0.001" max="10000" step="0.1"
                                  value={selectedEntity.dimensionsMeters[axis]}
                                  onChange={event=>editDimension(axis,Number(event.target.value))}/>
                              </label>
                            ))}
                          </div>
                          <div className="sm:col-span-2 grid grid-cols-3 gap-2" aria-label="Solid position in metres">
                            {([0,1,2] as const).map(axis=>(
                              <label key={axis} className="text-xs">Position {["X","Y","Z"][axis]} (m)
                                <input className={inputLabel} aria-label={"Position "+["X","Y","Z"][axis]+" (m)"}
                                  type="number" min="-100000" max="100000" step="0.1"
                                  value={selectedEntity.positionMeters[axis]}
                                  onChange={event=>editPosition(axis,Number(event.target.value))}/>
                              </label>
                            ))}
                          </div>
                          <div className="sm:col-span-2">
                            <button type="button" className={buttonClass} onClick={focusSelected}>
                              Focus selected object
                            </button>
                          </div>
                          <div className="sm:col-span-2 rounded-lg border border-border p-2">
                            <p className="text-xs font-semibold">Position and measure</p>
                            <div className="mt-2 flex flex-wrap items-end gap-2">
                              <label className="text-xs">Snap spacing (metres)
                                <select className={inputLabel} aria-label="Grid snap spacing"
                                  value={gridStep} onChange={e=>setGridStep(Number(e.target.value))}>
                                  <option value={0.1}>0.1 m</option><option value={0.5}>0.5 m</option>
                                  <option value={1}>1 m</option><option value={5}>5 m</option>
                                </select>
                              </label>
                              <button type="button" className={buttonClass}
                                onClick={()=>editSelected(snapSolidPosition(selectedEntity,gridStep))}>
                                Snap selected to grid
                              </button>
                            </div>
                            <label className="mt-2 block text-xs">Measure to another solid
                              <select className={inputLabel} aria-label="Measure distance to solid"
                                value={measurementTarget?.id??""}
                                onChange={e=>setMeasureTargetId(e.target.value)}>
                                <option value="">Choose second solid</option>
                                {project?.entities.filter(e=>e.id!==selectedEntity.id).map(e=>
                                  <option key={e.id} value={e.id}>{e.name}</option>)}
                              </select>
                            </label>
                            {measurement&&<div role="status" className="mt-2 text-xs"
                              aria-label="Measured geometric distance">
                              <p>Center-to-center: {measurement.centerDistanceMeters.toFixed(4)} m</p>
                              <p>Horizontal distance: {measurement.horizontalDistanceMeters.toFixed(4)} m</p>
                              <p>Offset X/Y/Z: {measurement.deltaMeters.map(v=>v.toFixed(3)).join(" / ")} m</p>
                              {spatialClearance&&<>
                                <p>AABB clearance lower bound: {spatialClearance.gapLowerBoundMeters.toFixed(4)} m</p>
                                <p>Bounds status: {spatialClearance.status.replaceAll("-"," ")}</p>
                                {spatialClearance.status==="box-intersection"&&<p>
                                  Box overlap X/Y/Z: {spatialClearance.overlapDepthMeters.map(x=>x.toFixed(4)).join(" / ")} m
                                </p>}
                                <StudioNote>{spatialClearance.validity}</StudioNote>
                              </>}
                            </div>}
                          </div>
                          <label>Material assumption
                            <select className={inputLabel} value={selectedEntity.materialId??""}
                              onChange={event=>editSelected({materialId:event.target.value||null})}>
                              <option value="">No material: mass unknown</option>
                              {materials.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
                            </select>
                          </label>
                          <p>Volume: <strong>{metric(selectedQuantities.volumeM3,"m³")}</strong></p>
                          <p>Mass: <strong>{selectedQuantities.massKg===null?"Unknown":metric(selectedQuantities.massKg,"kg")}</strong></p>
                          <StudioNote>
                            {selectedQuantities.massKg===null?"Unknown / Insufficient Evidence":
                              "Computed from geometry × user-assumed density. Not measured or structurally validated."}
                          </StudioNote>
                          <div className="sm:col-span-2 rounded-xl border border-border p-3"
                            aria-label="Multiple moving sphere impact experiment">
                            <h3 className="text-sm font-semibold">Sphere group</h3>
                            <StudioNote>
                              Give every sphere an X/Y/Z starting velocity. A bounded event-driven
                              3D solver checks each future impact, transfers the calculated impulse,
                              and continues to the next contact. For 2–12 non-overlapping spheres
                              with invented density. Independent simultaneous pairs are calculated;
                              contacts sharing a sphere are rejected, not guessed.
                            </StudioNote>
                            {groupSpheres.length<2||groupSpheres.length>12
                              ?<p className="mt-2 text-xs">Add 2–12 spheres and assign an invented material density to each.</p>
                              :<>
                                <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
                                  {groupSpheres.map((sphere,index)=>{
                                    const velocity=groupVelocities[sphere.id]??
                                      (index===0?[2,0,0] as Vec3:[0,0,0] as Vec3);
                                    return <div className="rounded border border-border p-2" key={sphere.id}>
                                      <p className="text-xs font-medium">{sphere.name} · {sphere.id.slice(0,8)}</p>
                                      <div className="grid grid-cols-3 gap-2">
                                        {([0,1,2] as const).map(axis=><label key={axis} className="text-xs">
                                          {["X","Y","Z"][axis]} m/s
                                          <input className={inputLabel} type="number" min={-100}
                                            max={100} step="any"
                                            aria-label={"Group "+sphere.id+" "+["X","Y","Z"][axis]+" speed"}
                                            value={velocity[axis]}
                                            onChange={e=>{
                                              const next=[...velocity] as [number,number,number];
                                              next[axis]=Number(e.target.value);
                                              setGroupVelocities(old=>({...old,[sphere.id]:next}));
                                              setGroupPlaying(false);setGroupRun(null);
                                            }}/>
                                        </label>)}
                                      </div>
                                    </div>;
                                  })}
                                </div>
                                <label className="mt-2 block text-xs">Assumed group restitution (0–1)
                                  <input className={inputLabel} type="number" min={0} max={1}
                                    step="0.05" aria-label="Group sphere restitution"
                                    value={groupRestitution} onChange={e=>{
                                      setGroupRestitution(Number(e.target.value));
                                      setGroupPlaying(false);setGroupRun(null);
                                    }}/>
                                </label>
                                <button type="button" className={buttonClass+" mt-2"}
                                  onClick={()=>{
                                    if(!project)return;
                                    try{
                                      const velocityInputs=Object.fromEntries(groupSpheres.map((s,i)=>[
                                        s.id,groupVelocities[s.id]??(i===0?[2,0,0]:[0,0,0]),
                                      ])) as Record<string,Vec3>;
                                      const run=runMultiSphereCollisions(project,velocityInputs,groupRestitution);
                                      setGroupRun(run);setGroupPlaying(false);setGroupTime(0);
                                      setSphereRun(null);setSpherePlaying(false);
                                      setCollisionRun(null);setCollisionPlaying(false);
                                      setError("");
                                      setMessage("Calculated successive 3D contacts with conserved momentum and audited energy.");
                                    }catch(cause){
                                      setGroupRun(null);setGroupPlaying(false);
                                      setError(cause instanceof Error?cause.message:"Unsupported multi-contact assumptions.");
                                    }
                                  }}>Calculate all sphere contacts</button>
                              </>}
                            {activeGroupRun&&(
                              <div className="mt-3 space-y-2 text-xs" aria-label="Group collision results">
                                <p>Actual computed contacts: {activeGroupRun.events.length}
                                  {" · "}assumed inertial spheres: {activeGroupRun.initial.length}</p>
                                <p>Momentum before/after (kg·m/s):
                                  {activeGroupRun.initialMomentumKgMps.map(x=>x.toPrecision(4)).join(" / ")}
                                  {" → "}
                                  {activeGroupRun.finalMomentumKgMps.map(x=>x.toPrecision(4)).join(" / ")}</p>
                                <p>Kinetic energy: {metric(activeGroupRun.totalInitialEnergyJ,"J")}
                                  {" → "}{metric(activeGroupRun.totalFinalEnergyJ,"J")};
                                  lost {metric(activeGroupRun.totalDissipatedEnergyJ,"J")}</p>
                                {activeGroupRun.events.map((event,i)=><p key={i}>
                                  Impact {i+1} at {event.atSeconds.toFixed(4)} s between
                                  {" "}{event.firstEntityId.slice(0,8)} and {event.secondEntityId.slice(0,8)}.
                                  Kinetic loss {metric(event.energyLostJ,"J")}
                                </p>)}
                                <label className="block">Group simulation time: {groupTime.toFixed(2)} s
                                  <input className="w-full" type="range" min={0}
                                    max={activeGroupRun.durationSeconds} step={0.01}
                                    aria-label="Explore group collision time" value={groupTime}
                                    onChange={e=>{
                                      setGroupPlaying(false);setGroupTime(Number(e.target.value));
                                    }}/>
                                </label>
                                {groupSample&&<p>Impacts completed at this moment: {groupSample.completedEvents}</p>}
                                <div className="flex flex-wrap gap-2">
                                  <button type="button" className={buttonClass}
                                    onClick={()=>{setGroupPlaying(false);setGroupTime(0);}}>Beginning</button>
                                  <button type="button" className={buttonClass}
                                    disabled={!activeGroupRun.events.some(event=>event.atSeconds<groupTime-1e-9)}
                                    onClick={()=>{setGroupPlaying(false);setGroupTime(previousEventTime(groupTime,activeGroupRun.durationSeconds,activeGroupRun.events.map(event=>event.atSeconds)));}}>
                                    Previous contact
                                  </button>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>setGroupPlaying(v=>!v)}>
                                    {groupPlaying?"Pause":"Play"}
                                  </button>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>{setGroupPlaying(false);setGroupTime(nextEventTime(groupTime,activeGroupRun.durationSeconds,activeGroupRun.events.map(event=>event.atSeconds)));}}>
                                    Next contact
                                  </button>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>{setGroupPlaying(false);setGroupTime(activeGroupRun.durationSeconds);}}>End</button>
                                  <select className={inputLabel} aria-label="Group impact playback rate"
                                    value={groupRate} onChange={e=>setGroupRate(Number(e.target.value))}>
                                    <option value={0.01}>0.01×</option><option value={0.1}>0.1×</option>
                                    <option value={1}>1×</option><option value={10}>10×</option>
                                    <option value={100}>100×</option>
                                  </select>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>downloadJson("world-lab-multi-sphere-evidence.json",activeGroupRun)}>
                                    Export group impact evidence
                                  </button>
                                </div>
                                <StudioNote>{activeGroupRun.validity}</StudioNote>
                              </div>
                            )}
                          </div>
                          <div className="sm:col-span-2 rounded-xl border border-border p-3"
                            aria-label="Three-dimensional sphere impact experiment">
                            <h3 className="text-sm font-semibold">Sphere collision</h3>
                            <StudioNote>
                              Two actual 3D spheres travel in straight lines from their positions in this world.
                              Calculate their first contact and the exact normal impulse, with invented
                              density and restitution assumptions. Off-axis strikes change all three axes.
                              No gravity, spin, fracture, friction or second collision is inferred.
                            </StudioNote>
                            {selectedEntity.shape!=="sphere"&&
                              <p className="text-xs">Select a sphere to use this spatial physics model.</p>}
                            <label className="mt-2 block text-xs">Other sphere
                              <select className={inputLabel} aria-label="Other sphere for 3D impact"
                                value={sphereOther?.shape==="sphere"&&
                                  sphereOther.id!==selectedEntity.id?sphereOtherId:""}
                                onChange={e=>{
                                  setSphereOtherId(e.target.value);setSphereRun(null);setSpherePlaying(false);
                                }}>
                                <option value="">Choose an invented sphere</option>
                                {project?.entities.filter(e=>e.shape==="sphere"&&e.id!==selectedEntity.id)
                                  .map(e=><option key={e.id} value={e.id}>
                                    {e.name} · {e.id.slice(0,8)}</option>)}
                              </select>
                            </label>
                            <div className="mt-2 grid grid-cols-3 gap-2">
                              {([0,1,2] as const).map(i=><label className="text-xs" key={"a"+i}>
                                First {["X","Y","Z"][i]} speed (m/s)
                                <input type="number" className={inputLabel} step="any" min={-100} max={100}
                                  aria-label={"First sphere "+["X","Y","Z"][i]+" velocity"}
                                  value={sphereFirstVelocity[i]} onChange={e=>{
                                    const next=[...sphereFirstVelocity] as [number,number,number];
                                    next[i]=Number(e.target.value);setSphereFirstVelocity(next);
                                    setSphereRun(null);setSpherePlaying(false);
                                  }}/>
                              </label>)}
                              {([0,1,2] as const).map(i=><label className="text-xs" key={"b"+i}>
                                Second {["X","Y","Z"][i]} speed (m/s)
                                <input type="number" className={inputLabel} step="any" min={-100} max={100}
                                  aria-label={"Second sphere "+["X","Y","Z"][i]+" velocity"}
                                  value={sphereSecondVelocity[i]} onChange={e=>{
                                    const next=[...sphereSecondVelocity] as [number,number,number];
                                    next[i]=Number(e.target.value);setSphereSecondVelocity(next);
                                    setSphereRun(null);setSpherePlaying(false);
                                  }}/>
                              </label>)}
                            </div>
                            <label className="mt-2 block text-xs">Assumed 3D restitution (0–1)
                              <input type="number" className={inputLabel} step={0.05} min={0} max={1}
                                aria-label="Three-dimensional collision restitution"
                                value={sphereRestitution} onChange={e=>{
                                  setSphereRestitution(Number(e.target.value));setSphereRun(null);setSpherePlaying(false);
                                }}/>
                            </label>
                            <button type="button" className={buttonClass+" mt-2"}
                              disabled={selectedEntity.shape!=="sphere"||!sphereOther||sphereOther.shape!=="sphere"}
                              onClick={()=>{
                                if(!project||!sphereOther)return;
                                try{
                                  const run=solveSphereImpact3d(project,selectedEntity.id,
                                    sphereOther.id,sphereFirstVelocity,sphereSecondVelocity,sphereRestitution);
                                  setSphereRun(run);setSphereTime(0);setSpherePlaying(false);
                                  setCollisionRun(null);setCollisionPlaying(false);
                                  setMessage("Calculated an isolated spatial contact and audited momentum, angular momentum and energy.");
                                  setError("");
                                }catch(cause){
                                  setSphereRun(null);setSpherePlaying(false);
                                  setError(cause instanceof Error?cause.message:"Unsupported spatial collision.");
                                }
                              }}>Calculate three-dimensional sphere impact</button>
                            {selectedSphereRun && (selectedSphereRun.firstEntityId===selectedEntity.id||
                              selectedSphereRun.secondEntityId===selectedEntity.id)&&(
                              <div className="mt-3 space-y-2 text-xs"
                                aria-label="Verified three-dimensional impact results">
                                <p>Impact: {metric(selectedSphereRun.impactTimeSeconds,"s")} ·
                                  masses: {metric(selectedSphereRun.firstMassKg,"kg")} /
                                  {metric(selectedSphereRun.secondMassKg,"kg")}</p>
                                <p>Contact normal X/Y/Z:
                                  {selectedSphereRun.impactNormal.map(v=>v.toPrecision(4)).join(" / ")}</p>
                                <p>Impulse X/Y/Z (N·s):
                                  {selectedSphereRun.impulseNs.map(v=>v.toPrecision(5)).join(" / ")}</p>
                                <p>Final first sphere velocity X/Y/Z (m/s):
                                  {selectedSphereRun.firstFinalVelocityMps.map(v=>v.toPrecision(5)).join(" / ")}</p>
                                <p>Final second sphere velocity X/Y/Z (m/s):
                                  {selectedSphereRun.secondFinalVelocityMps.map(v=>v.toPrecision(5)).join(" / ")}</p>
                                <p>Momentum X/Y/Z before (kg·m/s):
                                  {selectedSphereRun.momentumBeforeKgMps.map(v=>v.toPrecision(5)).join(" / ")}</p>
                                <p>Momentum X/Y/Z after (kg·m/s):
                                  {selectedSphereRun.momentumAfterKgMps.map(v=>v.toPrecision(5)).join(" / ")}</p>
                                <p>Angular momentum before/after (kg·m²/s):
                                  {selectedSphereRun.angularMomentumBeforeKgM2PerS.map(v=>v.toPrecision(5)).join(" / ")} /
                                  {selectedSphereRun.angularMomentumAfterKgM2PerS.map(v=>v.toPrecision(5)).join(" / ")}</p>
                                <p>Energy: {metric(selectedSphereRun.energyBeforeJ,"J")} before,
                                  {metric(selectedSphereRun.energyAfterJ,"J")} after,
                                  {metric(selectedSphereRun.dissipatedEnergyJ,"J")} dissipated.</p>
                                <label className="block">Spatial collision time: {sphereTime.toFixed(2)} s
                                  <input type="range" className="w-full"
                                    aria-label="Explore three-dimensional impact time"
                                    min={0} max={selectedSphereRun.durationSeconds} step={0.01}
                                    value={sphereTime} onChange={e=>{
                                      setSpherePlaying(false);setSphereTime(Number(e.target.value));
                                    }}/>
                                </label>
                                {sphereSample&&<p>Computed world coordinates, first /
                                  second sphere (metres):
                                  {sphereSample.firstCentreM.map(v=>v.toPrecision(4)).join(" / ")} ;
                                  {sphereSample.secondCentreM.map(v=>v.toPrecision(4)).join(" / ")}
                                </p>}
                                <div className="flex flex-wrap gap-2">
                                  <button type="button" className={buttonClass}
                                    onClick={()=>{setSpherePlaying(false);setSphereTime(0);}}>Beginning</button>
                                  <button type="button" className={buttonClass}
                                    disabled={sphereTime<=1e-9}
                                    onClick={()=>{setSpherePlaying(false);setSphereTime(previousEventTime(sphereTime,selectedSphereRun.durationSeconds,[selectedSphereRun.impactTimeSeconds]));}}>
                                    Previous contact
                                  </button>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>setSpherePlaying(v=>!v)}>
                                    {spherePlaying?"Pause":"Play"}
                                  </button>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>{setSpherePlaying(false);setSphereTime(nextEventTime(sphereTime,selectedSphereRun.durationSeconds,[selectedSphereRun.impactTimeSeconds]));}}>
                                    Next contact
                                  </button>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>{setSpherePlaying(false);setSphereTime(selectedSphereRun.durationSeconds);}}>End</button>
                                  <select className={inputLabel} aria-label="Three-dimensional collision playback rate"
                                    value={spherePlaybackRate} onChange={e=>setSpherePlaybackRate(Number(e.target.value))}>
                                    <option value={0.01}>0.01×</option><option value={0.1}>0.1×</option>
                                    <option value={1}>1×</option><option value={10}>10×</option>
                                    <option value={100}>100×</option>
                                  </select>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>downloadJson("world-lab-spatial-sphere-impact.json",selectedSphereRun)}>
                                    Export 3D impact evidence
                                  </button>
                                </div>
                                <StudioNote>{selectedSphereRun.validity}</StudioNote>
                              </div>
                            )}
                          </div>
                          <div className="sm:col-span-2 rounded-xl border border-border p-3"
                            aria-label="Object-to-object impact experiment">
                            <h3 className="text-sm font-semibold">Solid collision</h3>
                            <StudioNote>
                              Calculate a central X-direction collision in this world, without moving the saved geometry.
                              Objects need aligned Y/Z centres, a positive starting gap and invented material densities.
                              This is not a general 3D contact, deformation or fracture model.
                            </StudioNote>
                            <label className="mt-2 block text-xs">Second physical solid
                              <select className={inputLabel} aria-label="Other solid to collide with"
                                value={collisionPartner?.id!==selectedEntity.id?collisionOtherId:""}
                                onChange={event=>{
                                  setCollisionOtherId(event.target.value);
                                  setCollisionRun(null);setCollisionPlaying(false);
                                }}>
                                <option value="">Choose another solid</option>
                                {project?.entities.filter(e=>e.id!==selectedEntity.id).map(e=>
                                  <option key={e.id} value={e.id}>{e.name} · {e.id.slice(0,8)}</option>)}
                              </select>
                            </label>
                            <div className="mt-2 grid grid-cols-2 gap-2">
                              <label className="text-xs">Left speed (m/s)
                                <input aria-label="Collision left speed" className={inputLabel}
                                  type="number" min={-100} max={100} step="any"
                                  value={collisionLeftSpeed} onChange={e=>{
                                    setCollisionLeftSpeed(Number(e.target.value));
                                    setCollisionRun(null);setCollisionPlaying(false);
                                  }}/>
                              </label>
                              <label className="text-xs">Right speed (m/s)
                                <input aria-label="Collision right speed" className={inputLabel}
                                  type="number" min={-100} max={100} step="any"
                                  value={collisionRightSpeed} onChange={e=>{
                                    setCollisionRightSpeed(Number(e.target.value));
                                    setCollisionRun(null);setCollisionPlaying(false);
                                  }}/>
                              </label>
                              <label className="col-span-2 text-xs">Assumed restitution coefficient (0–1)
                                <input aria-label="Collision restitution" className={inputLabel}
                                  type="number" min={0} max={1} step={0.1}
                                  value={collisionRestitution} onChange={e=>{
                                    setCollisionRestitution(Number(e.target.value));
                                    setCollisionRun(null);setCollisionPlaying(false);
                                  }}/>
                              </label>
                            </div>
                            <button type="button" className={buttonClass+" mt-2"}
                              disabled={!collisionPartner||collisionPartner.id===selectedEntity.id}
                              onClick={()=>{
                                if(!project||!collisionPartner)return;
                                try{
                                  const run=calculateObjectCollision(project,selectedEntity.id,
                                    collisionPartner.id,collisionLeftSpeed,collisionRightSpeed,
                                    collisionRestitution);
                                  setCollisionRun(run);setCollisionTime(0);setCollisionPlaying(false);
                                  setError("");setMessage("Computed physical impact, momentum and dissipated energy from invented density.");
                                }catch(cause){
                                  setCollisionRun(null);setCollisionPlaying(false);
                                  setError(cause instanceof Error?cause.message:"Collision assumptions unsupported.");
                                }
                              }}>Calculate two-body collision</button>
                            {selectedCollision && (selectedCollision.leftEntityId===selectedEntity.id||
                              selectedCollision.rightEntityId===selectedEntity.id)&&(
                              <div className="mt-3 space-y-2 text-xs"
                                aria-label="Calculated collision motion and energy">
                                <p>Invented mass left/right: {metric(selectedCollision.leftMassKg,"kg")} / {metric(selectedCollision.rightMassKg,"kg")}</p>
                                <p>Impact time: {metric(selectedCollision.impactTimeSeconds,"s")}. Impulse: {metric(selectedCollision.impulseNs,"N·s")}</p>
                                <p>Velocity after impact, left/right: {metric(selectedCollision.leftFinalVelocityMps,"m/s")} / {metric(selectedCollision.rightFinalVelocityMps,"m/s")}</p>
                                <p>Momentum before/after: {metric(selectedCollision.momentumBeforeKgMps,"kg·m/s")} / {metric(selectedCollision.momentumAfterKgMps,"kg·m/s")}</p>
                                <p>Energy before/after: {metric(selectedCollision.energyBeforeJ,"J")} / {metric(selectedCollision.energyAfterJ,"J")}. Dissipated: {metric(selectedCollision.dissipatedEnergyJ,"J")}</p>
                                <label className="block">Explore collision time: {collisionTime.toFixed(2)} s
                                  <input className="w-full" aria-label="Explore collision time" type="range"
                                    min={0} max={selectedCollision.durationSeconds} step={0.01}
                                    value={collisionTime} onChange={e=>{
                                      setCollisionPlaying(false);setCollisionTime(Number(e.target.value));
                                    }}/>
                                </label>
                                {collisionSample&&<>
                                  <p>Live centre X, left/right: {metric(collisionSample.leftCenterXM,"m")} / {metric(collisionSample.rightCenterXM,"m")}</p>
                                  <p>Phase: {collisionSample.collided?"after impact":"approaching"}</p>
                                </>}
                                <div className="flex flex-wrap gap-2">
                                  <button type="button" className={buttonClass}
                                    onClick={()=>{setCollisionPlaying(false);setCollisionTime(0);}}>Beginning</button>
                                  <button type="button" className={buttonClass}
                                    disabled={collisionTime<=1e-9}
                                    onClick={()=>{setCollisionPlaying(false);setCollisionTime(previousEventTime(collisionTime,selectedCollision.durationSeconds,[selectedCollision.impactTimeSeconds]));}}>
                                    Previous contact
                                  </button>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>setCollisionPlaying(v=>!v)}>
                                    {collisionPlaying?"Pause":"Play"}
                                  </button>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>{setCollisionPlaying(false);setCollisionTime(nextEventTime(collisionTime,selectedCollision.durationSeconds,[selectedCollision.impactTimeSeconds]));}}>
                                    Next contact
                                  </button>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>{setCollisionPlaying(false);setCollisionTime(selectedCollision.durationSeconds);}}>End</button>
                                  <select className={inputLabel} aria-label="Collision playback speed"
                                    value={collisionPlaybackRate} onChange={e=>setCollisionPlaybackRate(Number(e.target.value))}>
                                    <option value={0.01}>0.01×</option><option value={0.1}>0.1×</option>
                                    <option value={1}>1×</option><option value={10}>10×</option>
                                    <option value={100}>100×</option>
                                  </select>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>downloadJson("world-lab-two-body-collision-evidence.json",selectedCollision)}>
                                    Export collision evidence
                                  </button>
                                </div>
                                <StudioNote>{selectedCollision.validity}</StudioNote>
                              </div>
                            )}
                          </div>
                          <div className="sm:col-span-2 rounded-xl border border-border p-3"
                            aria-label="Invented material bending experiment">
                            <h3 className="text-sm font-semibold">Beam stiffness</h3>
                            <StudioNote>
                              Treat a rectangular box as a cantilever: length along X, vertical depth along Y,
                              width along Z, clamped at its left end and loaded at its free end.
                              This uses your assumed Young's modulus, not a known strength or failure limit.
                            </StudioNote>
                            <label className="mt-2 block text-xs">
                              Downward end load (newtons)
                              <input type="number" className={inputLabel}
                                aria-label="Cantilever end load" min={0} max={100000000} step="any"
                                value={beamLoadN} onChange={event=>{
                                  setBeamLoadN(Number(event.target.value));setBeamRun(null);
                                }}/>
                            </label>
                            <button className={buttonClass+" mt-2"} type="button"
                              disabled={selectedEntity.shape!=="box"||
                                selectedMaterial?.youngModulusPa==null||
                                selectedMaterial.youngModulusPa<=0}
                              onClick={()=>{
                                if(!project||!selectedEntity)return;
                                try{
                                  const computed=calculateStructuralBending(project,selectedEntity.id,beamLoadN);
                                  setBeamRun(computed);setError("");
                                  setMessage("Calculated an ideal small-deflection beam from explicitly assumed material stiffness.");
                                }catch(cause){
                                  setBeamRun(null);
                                  setError(cause instanceof Error?cause.message:"Unsupported structural assumptions.");
                                }
                              }}>Calculate elastic bending</button>
                            {selectedEntity.shape!=="box"&&<StudioNote>
                              Only rectangular box beams are supported by this equation.
                            </StudioNote>}
                            {selectedMaterial?.youngModulusPa==null&&<StudioNote>
                              Assign invented matter with a positive Young's modulus before testing stiffness.
                            </StudioNote>}
                            {beamRun&&beamRun.entityId===selectedEntity.id&&
                              beamRun.projectId===project?.id&&beamRun.projectRevision===project.revision&&
                              beamRun.appliedForceN===beamLoadN&&(
                              <div className="mt-2 space-y-1 text-xs"
                                aria-label="Calculated hypothetical bending results">
                                <p>Free-end deflection: {metric(beamRun.maximumTipDeflectionM,"m")}</p>
                                <p>Maximum bending stress: {metric(beamRun.maximumBendingStressPa,"Pa")}</p>
                                <p>Maximum surface strain: {beamRun.maximumSurfaceStrain.toExponential(4)} (dimensionless)</p>
                                <p>Geometric bending stiffness EI: {metric(beamRun.bendingStiffnessNm2,"N·m²")}</p>
                                <StudioNote>{beamRun.validity}</StudioNote>
                                <button type="button" className={buttonClass} onClick={()=>
                                  downloadJson("world-lab-structural-bending-evidence.json",beamRun)}>
                                  Export assumed bending evidence
                                </button>
                              </div>
                            )}
                          </div>
                          <div className="sm:col-span-2 rounded-xl border border-border p-3" aria-label="Fluid displacement and buoyancy experiment">
                            <h3 className="text-sm font-semibold">Buoyancy</h3>
                            <StudioNote>
                              Calculate liquid displacement, upward force and possible floating depth from this solid's geometry.
                              An unknown invented density stays unknown.
                            </StudioNote>
                            <div className="mt-2 grid grid-cols-2 gap-2">
                              <label className="text-xs">Assumed liquid density (kg/m³)
                                <input type="number" className={inputLabel} aria-label="Liquid density"
                                  min={0.01} max={25000} step={50} value={fluidDensity}
                                  onChange={e=>{setFluidDensity(Number(e.target.value));setFluidRun(null);}} />
                              </label>
                              <label className="text-xs">Depth under liquid surface (m)
                                <input type="number" className={inputLabel} aria-label="Immersion depth"
                                  min={0} max={selectedEntity.dimensionsMeters[1]} step={0.1}
                                  value={fluidDepth} onChange={e=>{setFluidDepth(Number(e.target.value));setFluidRun(null);}} />
                              </label>
                            </div>
                            <div className="mt-2 grid grid-cols-2 gap-2">
                              <label className="text-xs">Level of liquid above ground (m)
                                <input className={inputLabel} type="number" min={0} max={20} step={0.1}
                                  aria-label="Fluid surface height" value={fluidSurfaceHeight}
                                  onChange={e=>{setFluidSurfaceHeight(Number(e.target.value));setFluidMotionPlaying(false);setFluidMotionRun(null);}}/>
                              </label>
                              <label className="text-xs">Assumed drag (N·s/m)
                                <input className={inputLabel} type="number" min={0} max={10000} step={10}
                                  aria-label="Fluid linear drag" value={fluidDrag}
                                  onChange={e=>{setFluidDrag(Number(e.target.value));setFluidMotionPlaying(false);setFluidMotionRun(null);}}/>
                              </label>
                            </div>
                            <button type="button" className={buttonClass+" mt-2"} onClick={simulateFluidMotion}>
                              Simulate floating or sinking over time
                            </button>
                            {selectedFluidMotion&&fluidMotionSample&&
                              <div className="mt-2 rounded-lg border border-border p-2 text-xs"
                                aria-label="Time-dependent fluid mechanics results">
                                <p>Simulated time: {fluidMotionSample.timeSeconds.toFixed(3)} seconds</p>
                                <p>Bottom height: {fluidMotionSample.bottomHeightM.toFixed(4)} m</p>
                                <p>Vertical velocity: {fluidMotionSample.velocityMps.toFixed(4)} m/s</p>
                                <p>Submerged depth: {fluidMotionSample.immersionDepthM.toFixed(4)} m</p>
                                <p>Calculated buoyancy: {fluidMotionSample.buoyancyForceN.toFixed(3)} N</p>
                                <p>Assumed viscous drag: {fluidMotionSample.dragForceN.toFixed(3)} N</p>
                                <p>Energy residual: {fluidMotionSample.energyResidualJ.toExponential(3)} J</p>
                                <label className="block">Explore fluid time
                                  <input className="w-full" type="range" aria-label="Explore fluid motion time"
                                    min={0} max={selectedFluidMotion.input.durationSeconds}
                                    step={selectedFluidMotion.stepSeconds} value={fluidMotionTime}
                                    onChange={e=>{setFluidMotionPlaying(false);setFluidMotionTime(Number(e.target.value));}}/>
                                </label>
                                <div className="flex flex-wrap gap-2">
                                  <button type="button" className={buttonClass}
                                    onClick={()=>setFluidMotionPlaying(v=>!v)}>
                                    {fluidMotionPlaying?"Pause fluid":"Play fluid"}
                                  </button>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>{setFluidMotionPlaying(false);setFluidMotionTime(0);}}>Reset fluid</button>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>{setFluidMotionPlaying(false);setFluidMotionTime(t=>
                                      Math.min(selectedFluidMotion.input.durationSeconds,
                                        t+selectedFluidMotion.stepSeconds));}}>Step fluid</button>
                                  <select className={inputLabel} aria-label="Fluid playback speed"
                                    value={fluidMotionRate} onChange={e=>setFluidMotionRate(Number(e.target.value))}>
                                    <option value={0.1}>0.1× slow</option>
                                    <option value={1}>1× normal</option>
                                    <option value={4}>4× fast</option>
                                  </select>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>downloadJson("world-lab-fluid-motion-evidence.json",selectedFluidMotion)}>
                                    Export fluid trajectory evidence
                                  </button>
                                </div>
                                <StudioNote>{selectedFluidMotion.validity}</StudioNote>
                                <StudioNote>The blue 3D plane is an illustrative assumed fluid surface; vertical position follows the calculated trajectory.</StudioNote>
                              </div>}
                            <button type="button" className={buttonClass+" mt-2"} onClick={runFluidTest}>
                              Calculate buoyancy
                            </button>
                            {fluidRun && fluidRun.projectId===project?.id &&
                              fluidRun.projectRevision===project?.revision &&
                              fluidRun.entityId===selectedEntity.id && (
                              <div className="mt-2 space-y-1 text-xs" aria-label="Calculated buoyancy results">
                                <WorldLabFluidCutaway entity={selectedEntity} result={fluidRun}/>
                                <p>Displaced liquid: {fluidRun.immersedVolumeM3.toFixed(5)} m³</p>
                                <p>Upward buoyancy: {fluidRun.buoyancyForceN.toFixed(3)} N</p>
                                <p>Bottom gauge pressure: {fluidRun.bottomGaugePressurePa.toFixed(1)} Pa</p>
                                <p>Status: {fluidRun.floatingStatus.replaceAll("-"," ")}</p>
                                <p>Net upward force: {fluidRun.netUpwardForceN===null?"Unknown material mass":fluidRun.netUpwardForceN.toFixed(3)+" N"}</p>
                                <p>Equilibrium draft: {fluidRun.equilibriumDraftM===null?"Unknown":fluidRun.equilibriumDraftM.toFixed(4)+" m"}</p>
                                <button type="button" className={buttonClass} onClick={()=>
                                  downloadJson("world-lab-buoyancy-evidence.json",fluidRun)}>Export fluid evidence</button>
                                <StudioNote>{fluidRun.validity}</StudioNote>
                              </div>
                            )}
                          </div>
                          <div className="sm:col-span-2 rounded-xl border border-border p-3" aria-label="Electrical and mechanical actuator experiment">
                            <h3 className="text-sm font-semibold">Actuator</h3>
                            <StudioNote>
                              Design a simple electric actuator. Electricity builds coil current, creates lifting force,
                              moves your object and generates back-EMF and resistance heat. The same equations exchange
                              energy between the electrical and physical systems.
                            </StudioNote>
                            <label className="mt-2 flex items-center gap-2 text-xs">
                              <input aria-label="Include coil heating feedback" type="checkbox"
                                checked={actuatorHeatEnabled} onChange={e=>{setActuatorHeatEnabled(e.target.checked);setActuatorRun(null);setActuatorPlaying(false);setActuatorAudit(null);}} />
                              Include calculated coil heating and resistance feedback
                            </label>
                            {actuatorHeatEnabled && <details className="mt-2">
                              <summary className="cursor-pointer text-xs">Adjust thermal assumptions</summary>
                              <div className="grid grid-cols-2 gap-2">
                                <label className="text-xs">Coil heat capacity (J/K)
                                  <input aria-label="Coil heat capacity" type="number" className={inputLabel}
                                    min={1} max={1000000} value={coilHeatCapacity}
                                    onChange={e=>{setCoilHeatCapacity(Number(e.target.value));setActuatorRun(null);setActuatorPlaying(false);}} />
                                </label>
                                <label className="text-xs">Cooling (W/K)
                                  <input aria-label="Coil cooling conductance" type="number" className={inputLabel}
                                    min={0} max={10000} step={0.1} value={coilCooling}
                                    onChange={e=>{setCoilCooling(Number(e.target.value));setActuatorRun(null);setActuatorPlaying(false);}} />
                                </label>
                              </div>
                              <StudioNote>These are hypothetical thermal properties, not measurements.</StudioNote>
                            </details>}
                            <details className="mt-2">
                              <summary className="cursor-pointer text-xs">Adjust electrical power and force</summary>
                              <div className="mt-2 grid grid-cols-2 gap-2">
                                <label className="text-xs">Voltage (V)
                                  <input aria-label="Actuator supply voltage" type="number" className={inputLabel}
                                    min={0} max={1000} step={1} value={actuatorVoltage}
                                    onChange={e=>{setActuatorPlaying(false);setActuatorRun(null);setActuatorVoltage(Number(e.target.value));}} />
                                </label>
                                <label className="text-xs">Actuator strength (N/A)
                                  <input aria-label="Actuator force constant" type="number" className={inputLabel}
                                    min={0} max={10000} step={0.5} value={actuatorConstant}
                                    onChange={e=>{setActuatorPlaying(false);setActuatorRun(null);setActuatorConstant(Number(e.target.value));}} />
                                </label>
                              </div>
                            </details>
                            <label className="mt-2 flex items-center gap-2 text-xs">
                              <input type="checkbox" aria-label="Open motor supply switch during experiment"
                                checked={actuatorPowerOffAt!==null}
                                onChange={e=>{
                                  setActuatorPowerOffAt(e.target.checked?2:null);
                                  setActuatorPlaying(false);setActuatorRun(null);setActuatorAudit(null);
                                }}/>
                              Open the motor supply switch during the run
                            </label>
                            {actuatorPowerOffAt!==null&&<div className="mt-1 rounded border border-border p-2">
                              <label className="block text-xs" htmlFor="worldlab-motor-power-off">
                                Switch opens at {actuatorPowerOffAt.toFixed(3)} s
                              </label>
                              <input id="worldlab-motor-power-off" className="w-full" type="range"
                                min="0" max="4" step={1/240} value={actuatorPowerOffAt}
                                onChange={e=>{
                                  setActuatorPowerOffAt(Number(e.target.value));
                                  setActuatorPlaying(false);setActuatorRun(null);setActuatorAudit(null);
                                }}/>
                              <StudioNote>
                                Supply voltage becomes zero at this exact event. The modeled coil current decays continuously through its R–L path; arcing, fuse damage and contact bounce are outside this model.
                              </StudioNote>
                            </div>}
                            <button type="button" className={buttonClass+" mt-2"}
                              disabled={selectedQuantities.massKg===null} onClick={()=>startActuatorWithSelectedSolid(false)}>
                              Power this solid
                            </button>
                            {project?.networks?.[0] && <button type="button" className={buttonClass+" mt-2 ml-2"}
                              disabled={selectedQuantities.massKg===null}
                              onClick={()=>startActuatorWithSelectedSolid(true)}>
                              Wire motor to circuit
                            </button>}
                            {project?.digitalNetworks?.[0]?.outputs.map(output=>
                              <button key={output.id} type="button" className={buttonClass+" mt-2 ml-2"}
                                disabled={selectedQuantities.massKg===null}
                                onClick={()=>startDigitalMotor(output.id)}>
                                Drive with invented logic: {output.label}
                              </button>)}
                            {selectedActuator && actuatorSample && (
                              <div className="mt-3 space-y-2" aria-label="Coupled electromechanical results">
                                <StudioNote>
                                  Computed hypothetical electromechanical system · not measured
                                </StudioNote>
                                <dl className="grid grid-cols-2 gap-2 text-xs">
                                  <div><dt>Height above ground</dt><dd>{actuatorSample.heightM.toFixed(3)} m</dd></div>
                                  <div><dt>Coil current</dt><dd>{actuatorSample.coilCurrentA.toFixed(3)} A</dd></div>
                                  <div><dt>Upward force</dt><dd>{actuatorSample.motorForceN.toFixed(3)} N</dd></div>
                                  <div><dt>Back-EMF</dt><dd>{actuatorSample.backEmfV.toFixed(3)} V</dd></div>
                                  <div><dt>Coil heat</dt><dd>{actuatorSample.resistiveHeatW.toFixed(3)} W</dd></div>
                                  {actuatorSample.coilTemperatureK !== undefined && actuatorSample.coilTemperatureK !== null && <>
                                    <div><dt>Coil temperature</dt><dd>{actuatorSample.coilTemperatureK.toFixed(2)} K</dd></div>
                                    <div><dt>Hot resistance</dt><dd>{actuatorSample.coilResistanceOhm?.toFixed(3)} Ω</dd></div>
                                    <div><dt>Stored coil heat</dt><dd>{actuatorSample.thermalEnergyJ?.toFixed(3)} J</dd></div>
                                    <div><dt>Cooling loss</dt><dd>{actuatorSample.coolingPowerW?.toFixed(3)} W</dd></div>
                                  </>}
                                  <div><dt>Energy balance difference</dt><dd>{actuatorSample.energyResidualJ.toFixed(4)} J</dd></div>
                                </dl>
                                {digitalMotorRun && digitalMotorRun.projectId===project?.id &&
                                  digitalMotorRun.projectRevision===project.revision &&
                                  digitalMotorRun.entityId===selectedEntity?.id &&
                                  digitalMotorRun.motor===actuatorRun && (
                                  <div className="rounded border border-border p-2 text-xs"
                                    aria-label="Computed invented digital controller">
                                    <p>Invented logic output: {digitalMotorRun.logicBit} (assumed Boolean)</p>
                                    <p>Applied ideal motor voltage: {digitalMotorRun.motor.input.supplyVoltageV.toFixed(3)} V</p>
                                    <StudioNote>{digitalMotorRun.validity}</StudioNote>
                                    <button type="button" className={buttonClass+" mt-2"}
                                      onClick={()=>downloadJson("world-lab-digital-motor-evidence.json",digitalMotorRun)}>
                                      Export linked digital-to-motion evidence
                                    </button>
                                  </div>
                                )}
                                {wiredMotorRun && wiredMotorRun.projectRevision===project?.revision &&
                                  wiredMotorRun.entityId===selectedEntity?.id && (
                                  <div className="text-xs" aria-label="Connected motor and source results">
                                    <p>Connected source voltage: {wiredMotorRun.motor.input.supplyVoltageV.toFixed(3)} V</p>
                                    <p>Total source current: {wiredMotorRun.samples[
                                      Math.min(wiredMotorRun.samples.length-1,Math.round(actuatorTime/wiredMotorRun.motor.solverStepSeconds))
                                    ].sourceBranchCurrentA.toFixed(4)} A (source convention)</p>
                                    <p>Parallel resistor heating: {wiredMotorRun.dc.resistivePowerW.toFixed(3)} W</p>
                                    <p>This motor is wired across an ideal voltage source; its dynamic current is counted alongside the passive loads.</p>
                                    <button type="button" className={buttonClass} onClick={()=>
                                      downloadJson("world-lab-wired-motor-evidence.json",wiredMotorRun)}>
                                      Export connected evidence
                                    </button>
                                  </div>
                                )}
                                {actuatorAudit && (
                                  <p className="text-xs text-muted-foreground" role={actuatorAudit.status === "outside-internal-tolerance" ? "alert" : undefined}>
                                    Numerical self-check: {actuatorAudit.status === "within-internal-tolerance"
                                      ? "within internal tolerance" : actuatorAudit.status === "unavailable"
                                        ? "not available" : "outside internal tolerance"}.
                                    {" "}{actuatorAudit.explanation}
                                    {actuatorAudit.maximumRelativeStateDifference !== null && (
                                      <> Step-refinement difference: {(100 * actuatorAudit.maximumRelativeStateDifference).toFixed(3)}%.
                                      Energy residual fraction: {(100 * (actuatorAudit.maximumEnergyResidualFraction ?? 0)).toFixed(3)}%.</>
                                    )}
                                  </p>
                                )}
                                <WorldLabMotorInternalsPanel run={selectedActuator}
                                  sample={actuatorSample} timeSeconds={actuatorTime}/>
                                <label className="block text-xs">Explore motor time
                                  <input aria-label="Explore motor time" type="range" min={0} className="w-full"
                                    max={selectedActuator.input.durationSeconds} step={selectedActuator.solverStepSeconds}
                                    value={actuatorTime}
                                    onChange={e=>{setActuatorPlaying(false);setActuatorTime(Number(e.target.value));}} />
                                </label>
                                <div className="flex flex-wrap gap-2">
                                  <button type="button" className={buttonClass}
                                    onClick={()=>setActuatorPlaying(v=>!v)}>
                                    {actuatorPlaying?"Pause motor":"Play motor"}
                                  </button>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>{setActuatorPlaying(false);setActuatorTime(0);}}>Reset motor</button>
                                  <select className={inputLabel} aria-label="Motor playback speed"
                                    value={actuatorRate} onChange={e=>setActuatorRate(Number(e.target.value))}>
                                    <option value={0.1}>0.1× slow</option>
                                    <option value={1}>1× normal</option>
                                    <option value={4}>4× fast</option>
                                  </select>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>downloadJson("world-lab-electric-actuator-evidence.json",selectedActuator)}>
                                    Export motor evidence
                                  </button>
                                </div>
                                <StudioNote>{selectedActuator.validity}</StudioNote>
                              </div>
                            )}
                          </div>
                          <div className="sm:col-span-2 rounded-xl border border-border p-3" aria-label="Physical drop experiment">
                            <h3 className="text-sm font-semibold">Drop & bounce</h3>
                            <StudioNote>
                              Release this object, predict gravity and contact, and watch its modeled motion.
                              Density is your assumption; air drag and the ground are simplified.
                            </StudioNote>
                            <details className="mt-2">
                              <summary className="cursor-pointer text-xs">Change test conditions</summary>
                              <div className="mt-2 grid grid-cols-2 gap-2">
                                <label className="text-xs">Height (m)
                                  <input className={inputLabel} aria-label="Drop release height in metres"
                                    type="number" min="0" max="100" step="0.5"
                                    value={dropHeight} onChange={e => {setDropPlaying(false);setDropRun(null);setDropHeight(Number(e.target.value));}} />
                                </label>
                                <label className="text-xs">Bounciness
                                  <input className={inputLabel} aria-label="Drop restitution"
                                    type="number" min="0" max="1" step="0.05"
                                    value={dropBounce} onChange={e => {setDropPlaying(false);setDropRun(null);setDropBounce(Number(e.target.value));}} />
                                </label>
                              </div>
                            </details>
                            <button type="button" className={buttonClass + " mt-2"}
                              disabled={selectedQuantities.massKg === null} onClick={startDropWithSelectedSolid}>
                              Drop this solid
                            </button>
                            {selectedDrop && dropSample && (
                              <div className="mt-3 space-y-2" aria-label="Computed drop results">
                                <p className="text-xs">Model result · {selectedDrop.inputEvidence.replaceAll("-", " ")} · not measured</p>
                                <dl className="grid grid-cols-2 gap-2 text-xs">
                                  <div><dt>Time</dt><dd>{dropSample.timeSeconds.toFixed(2)} s</dd></div>
                                  <div><dt>Height above surface</dt><dd>{dropSample.heightAboveGroundM.toFixed(2)} m</dd></div>
                                  <div><dt>Vertical speed</dt><dd>{dropSample.speedMps.toFixed(2)} m/s</dd></div>
                                  <div><dt>Estimated impacts</dt><dd>{selectedDrop.impactCount}</dd></div>
                                </dl>
                                <label className="block text-xs">Explore drop time
                                  <input type="range" aria-label="Explore drop time" className="w-full" min="0"
                                    max={selectedDrop.input.durationSeconds} step={selectedDrop.stepSeconds}
                                    value={dropTime} onChange={e=>{setDropPlaying(false);setDropTime(Number(e.target.value));}} />
                                </label>
                                <div className="flex flex-wrap gap-2">
                                  <button type="button" className={buttonClass}
                                    onClick={()=>setDropPlaying(v=>!v)}>{dropPlaying ? "Pause drop" : "Play drop"}</button>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>{setDropPlaying(false);setDropTime(0);}}>Reset drop</button>
                                  <button type="button" className={buttonClass}
                                    onClick={()=>downloadJson("the-world-lab-drop-evidence.json",selectedDrop)}>
                                    Export drop evidence
                                  </button>
                                  <select className={inputLabel} aria-label="Drop playback speed" value={dropPlaybackRate}
                                    onChange={e=>setDropPlaybackRate(Number(e.target.value))}>
                                    <option value={0.1}>0.1× slow</option>
                                    <option value={1}>1× normal</option>
                                    <option value={4}>4× fast</option>
                                  </select>
                                </div>
                                <StudioNote>{selectedDrop.validity}</StudioNote>
                              </div>
                            )}
                          </div>
                          <div className="sm:col-span-2">
                            <button type="button" className={buttonClass}
                              disabled={selectedQuantities.massKg === null}
                              onClick={startWithSelectedSolid}>Test this solid as spring mass</button>
                            <StudioNote>
                              Treat this object's geometry and your invented density as one lumped mass.
                              The spring stiffness remains a separate assumption. This is not deformation,
                              collision or material certification.
                            </StudioNote>
                          </div>
                        </div>
                      )}
                    </div>
                <section className="mb-3 rounded-xl border border-border p-3" aria-label="Connected inventions and DC circuit">
                  <h3 className="text-sm font-semibold">Connect electricity</h3>
                  <StudioNote>Build a small connected circuit. Current and power are calculated from the wires (shared nodes), not animated guesses.</StudioNote>
                  {(project?.networks?.length??0)===0 && <button className={buttonClass+" mt-2"} type="button" onClick={createCircuit}>Build first circuit</button>}
                  {project?.networks?.[0] && <>
                    <WorldLabCircuitDiagram network={project.networks[0]}
                      result={dcRun?.projectId===project.id &&
                        dcRun.projectRevision===project.revision?dcRun:null}/>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {project.networks[0].components.filter(c=>c.kind==="dc-source" || c.kind==="resistor").map(c=>
                        <label key={c.id} className="text-xs">
                          {c.kind==="dc-source"?"Battery voltage (V)":"Resistor ("+c.id+") (Ω)"}
                          <input className={inputLabel} type="number" aria-label={c.kind==="dc-source"?"Battery voltage":"Resistance "+c.id}
                            min={c.kind==="dc-source"?-1000:0.01} max={c.kind==="dc-source"?1000:1000000000}
                            step={c.kind==="dc-source"?1:10}
                            value={c.kind==="dc-source"?c.voltageV:c.kind==="resistor"?c.resistanceOhm:0}
                            onChange={e=>updateCircuitValue(c.id,Number(e.target.value))}/>
                        </label>)}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className={buttonClass} onClick={()=>{
                        const net=project.networks?.[0];
                        if(!net||net.components.length>=48||
                          !net.components.some(c=>c.kind==="dc-source"))return;
                        mutateProject(p=>({...p,networks:(p.networks??[]).map((n,i)=>i? n:{
                          ...n,components:[...n.components,{id:crypto.randomUUID(),kind:"resistor" as const,
                            positiveNodeId:n.components.find(c=>c.kind==="dc-source")?.positiveNodeId??n.groundNodeId,
                            negativeNodeId:n.components.find(c=>c.kind==="dc-source")?.negativeNodeId??n.groundNodeId,
                            resistanceOhm:200}],
                        })}));
                      }}>Add parallel resistor</button>
                      <button type="button" className={buttonClass} onClick={calculateCircuit}>Calculate circuit</button>
                    </div>
                    <details className="mt-2 rounded-lg border border-border p-2" aria-label="Advanced circuit wiring">
                      <summary className="cursor-pointer text-xs font-medium">Connect more parts and wires</summary>
                      <StudioNote>
                        A wire is a shared named node. Place components between two different
                        nodes; unconnected nodes cannot be calculated until wired.
                      </StudioNote>
                      <div className="mt-2 flex flex-wrap items-end gap-2">
                        <label className="text-xs">New wire junction name
                          <input className={inputLabel} aria-label="New electrical node label"
                            maxLength={80} value={newCircuitNodeLabel}
                            onChange={e=>setNewCircuitNodeLabel(e.target.value)}/>
                        </label>
                        <button type="button" className={buttonClass}
                          disabled={!newCircuitNodeLabel.trim()||project.networks[0].nodes.length>=24}
                          onClick={()=>{
                            mutateProject(p=>({...p,networks:(p.networks??[]).map((n,i)=>i?n:
                              addCircuitNode(n,crypto.randomUUID(),newCircuitNodeLabel))}));
                            setNewCircuitNodeLabel("");
                          }}>Add wire junction</button>
                      </div>
                      <div className="mt-2 space-y-1">
                        {project.networks?.[0]?.nodes.map(node=><div className="flex items-center justify-between gap-2 text-xs"
                          key={node.id}>
                          <span>{node.label}{node.id===project.networks![0].groundNodeId?" (ground)":""}</span>
                          <button type="button" className={buttonClass}
                            disabled={node.id===project.networks![0].groundNodeId||
                              project.networks![0].nodes.length<=2||
                              project.networks![0].components.some(c=>
                                c.positiveNodeId===node.id||c.negativeNodeId===node.id)}
                            onClick={()=>mutateProject(p=>({...p,
                              networks:(p.networks??[]).map((n,i)=>i?n:removeUnusedCircuitNode(n,node.id)),
                            }))}>Remove unused</button>
                        </div>)}
                      </div>
                      <p className="mt-2 text-xs font-medium">Add resistor between two chosen junctions</p>
                      <div className="mt-1 grid grid-cols-2 gap-2">
                        <label className="text-xs">Positive-side junction
                          <select className={inputLabel} aria-label="New resistor positive node"
                            value={project.networks[0].nodes.some(n=>n.id===wirePositive)?wirePositive:""}
                            onChange={e=>setWirePositive(e.target.value)}>
                            <option value="">Choose node</option>
                            {project.networks[0].nodes.map(n=><option key={n.id} value={n.id}>{n.label}</option>)}
                          </select>
                        </label>
                        <label className="text-xs">Negative-side junction
                          <select className={inputLabel} aria-label="New resistor negative node"
                            value={project.networks[0].nodes.some(n=>n.id===wireNegative)?wireNegative:""}
                            onChange={e=>setWireNegative(e.target.value)}>
                            <option value="">Choose node</option>
                            {project.networks[0].nodes.map(n=><option key={n.id} value={n.id}>{n.label}</option>)}
                          </select>
                        </label>
                        <label className="text-xs">Assumed resistance (Ω)
                          <input className={inputLabel} aria-label="New wired resistor ohms"
                            type="number" min={0.01} max={1000000000}
                            value={wireResistance} onChange={e=>setWireResistance(Number(e.target.value))}/>
                        </label>
                        <button type="button" className={buttonClass}
                          disabled={project.networks[0].components.length>=48||
                            !project.networks[0].nodes.some(n=>n.id===wirePositive)||
                            !project.networks[0].nodes.some(n=>n.id===wireNegative)||
                            wirePositive===wireNegative||!Number.isFinite(wireResistance)||
                            wireResistance<0.01||wireResistance>1e9}
                          onClick={()=>mutateProject(p=>({...p,networks:(p.networks??[]).map((n,i)=>i?n:
                            addCircuitResistor(n,crypto.randomUUID(),wirePositive,wireNegative,wireResistance))}))}>
                          Connect resistor
                        </button>
                      </div>
                      <p className="mt-3 text-xs font-medium">Rewire existing components</p>
                      {project.networks[0].components.map(part=><div key={part.id}
                        className="mt-2 rounded border border-border p-2">
                        <p className="text-xs font-medium">
                          {part.kind==="dc-source"?"Source":part.kind==="resistor"?"Resistor":part.name}
                        </p>
                        <div className="mt-1 grid grid-cols-2 gap-2">
                          <label className="text-xs">Positive terminal
                            <select className={inputLabel} aria-label={"Positive node for "+part.id}
                              value={part.positiveNodeId}
                              onChange={e=>mutateProject(p=>({...p,networks:(p.networks??[]).map((n,i)=>i?n:
                                rewireCircuitPart(n,part.id,e.target.value,part.negativeNodeId))}))}>
                              {project.networks?.[0]?.nodes.map(node=>
                                <option key={node.id} value={node.id}>{node.label}</option>)}
                            </select>
                          </label>
                          <label className="text-xs">Negative terminal
                            <select className={inputLabel} aria-label={"Negative node for "+part.id}
                              value={part.negativeNodeId}
                              onChange={e=>mutateProject(p=>({...p,networks:(p.networks??[]).map((n,i)=>i?n:
                                rewireCircuitPart(n,part.id,part.positiveNodeId,e.target.value))}))}>
                              {project.networks?.[0]?.nodes.map(node=>
                                <option key={node.id} value={node.id}>{node.label}</option>)}
                            </select>
                          </label>
                        </div>
                      </div>)}
                      <StudioNote>
                        Calculations use these node connections and conservation equations.
                        This is a bounded DC reference, not a general transient circuit solver.
                      </StudioNote>
                    </details>
                    <details className="mt-2">
                      <summary className="cursor-pointer text-xs">Invent an unknown electrical device</summary>
                      <label className="block text-xs">Name
                        <input className={inputLabel} maxLength={120} aria-label="Invented device name"
                          value={inventedDeviceName} onChange={e=>setInventedDeviceName(e.target.value)}/>
                      </label>
                      <label className="block text-xs">Assumed behavior or unknown property
                        <input className={inputLabel} maxLength={500} aria-label="Invented device assumption"
                          value={inventedDeviceAssumption} onChange={e=>setInventedDeviceAssumption(e.target.value)}/>
                      </label>
                      <label className="block text-xs">Optional assumed equivalent resistance (Ω)
                        <input className={inputLabel} type="number" min={0.01} max={1000000000}
                          aria-label="Invented component assumed resistance" value={inventedDeviceResistance}
                          placeholder="Leave blank if unknown"
                          onChange={e=>setInventedDeviceResistance(e.target.value)}/>
                      </label>
                      <StudioNote>Only a declared Ohmic approximation can be calculated; this does not establish how an unknown invention really behaves.</StudioNote>
                      <button type="button" className={buttonClass} onClick={inventDevice}
                        disabled={!inventedDeviceName.trim()||!inventedDeviceAssumption.trim()||
                          (inventedDeviceResistance.trim()!==""
                            && (!Number.isFinite(Number(inventedDeviceResistance))||
                                Number(inventedDeviceResistance)<0.01||Number(inventedDeviceResistance)>1e9))||
                          project.networks[0].components.length>=48}>Add hypothetical device</button>
                      <StudioNote>Unknown parts do not receive fabricated electronic behavior.</StudioNote>
                      {project.networks[0].components.filter(c=>c.kind==="hypothetical-device"||c.kind==="resistor").map(c=>
                        <div key={c.id} className="mt-2 flex items-center justify-between gap-2 text-xs">
                          <span>{c.kind==="hypothetical-device"
                            ? c.name+(c.assumedResistanceOhm===undefined?" (unknown)": " (assumed "+c.assumedResistanceOhm+" Ω)")
                            :"Resistor ("+c.id+")"}</span>
                          <button type="button" className={buttonClass}
                            aria-label={"Remove circuit part "+c.id}
                            onClick={()=>mutateProject(p=>({...p,networks:(p.networks??[]).map((n,i)=>i?n:{
                              ...n,components:n.components.filter(x=>x.id!==c.id),
                            })}))}>Remove</button>
                        </div>)}
                    </details>
                    {dcRun && dcRun.projectId===project.id&&dcRun.projectRevision===project.revision&&
                      dcRun.networkId===project.networks[0].id && <div className="mt-2 text-xs" aria-label="Calculated circuit results">
                        <p>Positive source node: {dcRun.nodeVoltagesV[
                          project.networks[0].components.find(c=>c.kind==="dc-source")?.positiveNodeId??project.networks[0].groundNodeId
                        ]?.toFixed(3)} V</p>
                        <p>Delivered power: {dcRun.sourcePowerSuppliedW.toFixed(4)} W</p>
                        <p>Resistor and assumed-Ohmic-device heating: {dcRun.resistivePowerW.toFixed(4)} W</p>
                        {dcRun.assumedOhmicDeviceIds.length>0 && <p>Hypothetical equivalent resistors used:
                          {" "+dcRun.assumedOhmicDeviceIds.join(", ")}. Their properties are not measured.</p>}
                        <p>Conservation residual: {dcRun.powerResidualW.toExponential(2)} W</p>
                        {Object.entries(dcRun.branchCurrentsA).map(([id,current])=><p key={id}>{id}: {current.toFixed(5)} A</p>)}
                        <button type="button" className={buttonClass} onClick={()=>downloadJson("world-lab-dc-evidence.json",dcRun)}>Export DC evidence</button>
                        <StudioNote>{dcRun.validity}</StudioNote>
                      </div>}
                  </>}
                </section>
                  <section className="rounded-xl border border-border p-4" aria-label="New material proposal">
                    <h2 className="text-lg font-semibold">{editingMaterialId?"Revise material assumptions":"Invent a material"}</h2>
                    <StudioNote>
                      Propose a material not in any catalog. Unknown properties remain unknown;
                      no strength, chemistry or physical success is predicted by this reference model.
                    </StudioNote>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <label className="text-sm">Material name<input className={inputLabel} value={materialName}
                        maxLength={120} onChange={(event) => setMaterialName(event.target.value)} /></label>
                      <label className="text-sm">Assumed density (kg/m³), optional<input className={inputLabel}
                        type="number" min="0.001" value={density}
                        onChange={(event) => setDensity(event.target.value)} /></label>
                      <label className="text-sm">Assumed Young's modulus (Pa), optional<input className={inputLabel}
                        type="number" min="0" max="1000000000000000" step="any" value={youngModulus}
                        onChange={(event) => setYoungModulus(event.target.value)} /></label>
                      <label className="text-sm">Assumed thermal conductivity (W/m·K), optional
                        <input className={inputLabel} type="number" min="0.000001"
                          max="1000000" step="any" value={thermalConductivity}
                          onChange={event=>setThermalConductivity(event.target.value)}/></label>
                      <label className="text-sm">Assumed specific heat (J/kg·K), optional
                        <input className={inputLabel} type="number" min="0.01"
                          max="10000000" step="any" value={specificHeat}
                          onChange={event=>setSpecificHeat(event.target.value)}/></label>
                    </div>
                    <button type="button" className={buttonClass + " mt-3"} onClick={addMaterial}>
                      {editingMaterialId?"Save revised assumptions":"Record hypothetical material"}
                    </button>
                    {editingMaterialId&&<button type="button" className={buttonClass+" mt-3 ml-2"}
                      onClick={()=>{
                        setEditingMaterialId(null);setMaterialName("");setDensity("");setYoungModulus("");
                      }}>Cancel material edit</button>}
                    {materials.length > 0 && (
                      <ul className="mt-3 list-inside list-disc text-sm">
                        {materials.map((material) => <li key={material.id}>{material.name}: density {material.densityKgM3 === null ? "Unknown" : metric(material.densityKgM3, "kg/m³")};
                          modulus {material.youngModulusPa === null ? "Unknown" : metric(material.youngModulusPa,"Pa")} · Hypothetical / User-assumed
                          <button type="button" className={buttonClass+" ml-2"}
                            aria-label={"Revise assumptions for "+material.name}
                            onClick={()=>{
                              setEditingMaterialId(material.id);setMaterialName(material.name);
                              setDensity(material.densityKgM3===null?"":String(material.densityKgM3));
                              setYoungModulus(material.youngModulusPa===null?"":String(material.youngModulusPa));
                              setThermalConductivity(material.thermalConductivityWPerMK==null?
                                "":String(material.thermalConductivityWPerMK));
                              setSpecificHeat(material.specificHeatJPerKgK==null?
                                "":String(material.specificHeatJPerKgK));
                            }}>Revise assumptions</button>
                        </li>)}
                      </ul>
                    )}
                  </section>
        </StudioGroup>
        <StudioGroup id="experiments">
                  <section className="rounded-xl border border-border p-4" aria-label="Experiment controls">
                    <label htmlFor="worldlab-model" className="mb-1 block text-sm font-medium">Experiment</label>
                    <select id="worldlab-model" className={inputLabel} value={modelKind}
                      onChange={(event) => {
                        setModelKind(event.target.value as ModelInput["kind"]);
                        setPlaying(false); setDirty(true); setRunId(""); setComparisonRunId(""); setTimeSeconds(0);
                      }}>
                      <option value="damped-oscillator">Spring and moving mass</option>
                      <option value="rc-circuit">Battery and capacitor (RC)</option>
                      <option value="heat-rod">Heat flowing through a rod</option>
                    </select>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      {modelKind === "damped-oscillator" ? (
                        <>
                          <label className="text-sm">Mass (kg)<input className={inputLabel} type="number" min="0.001" max="10000" step="0.1"
                            value={mechanical.massKg} onChange={(event) => changeMechanical("massKg", Number(event.target.value))} /></label>
                          <label className="text-sm">Spring (N/m)<input className={inputLabel} type="number" min="0.001" max="1000000" step="0.5"
                            value={mechanical.springNPerM} onChange={(event) => changeMechanical("springNPerM", Number(event.target.value))} /></label>
                          <label className="text-sm">Damping (N·s/m)<input className={inputLabel} type="number" min="0" max="100000" step="0.1"
                            value={mechanical.dampingNsPerM} onChange={(event) => changeMechanical("dampingNsPerM", Number(event.target.value))} /></label>
                          <label className="text-sm">Initial position (m)<input className={inputLabel} type="number" min="-10" max="10" step="0.1"
                            value={mechanical.initialDisplacementM} onChange={(event) => changeMechanical("initialDisplacementM", Number(event.target.value))} /></label>
                        </>
                      ) : modelKind === "rc-circuit" ? (
                        <>
                          <label className="text-sm">Resistance (Ω)<input className={inputLabel} type="number" min="0.001" step="100"
                            value={circuit.resistanceOhm} onChange={(event) => changeCircuit("resistanceOhm", Number(event.target.value))} /></label>
                          <label className="text-sm">Capacitance (F)<input className={inputLabel} type="number" min="0.000000001" step="0.001"
                            value={circuit.capacitanceF} onChange={(event) => changeCircuit("capacitanceF", Number(event.target.value))} /></label>
                          <label className="text-sm">Supply (V)<input className={inputLabel} type="number" min="-1000" max="1000" step="1"
                            value={circuit.supplyVoltageV} onChange={(event) => changeCircuit("supplyVoltageV", Number(event.target.value))} /></label>
                          <label className="text-sm">Start voltage (V)<input className={inputLabel} type="number" min="-1000" max="1000" step="1"
                            value={circuit.initialVoltageV} onChange={(event) => changeCircuit("initialVoltageV", Number(event.target.value))} /></label>
                        </>
                      ) : (
                        <>
                          <label className="text-sm">Diffusivity (m²/s)<input className={inputLabel} type="number"
                            min="0.0000001" max="100" step="0.01" value={heat.thermalDiffusivityM2PerS}
                            onChange={event=>changeHeat("thermalDiffusivityM2PerS",Number(event.target.value))}/></label>
                          <label className="text-sm">Rod length (m)<input className={inputLabel} type="number"
                            min="0.1" max="100" step="0.1" value={heat.lengthMeters}
                            onChange={event=>changeHeat("lengthMeters",Number(event.target.value))}/></label>
                          <label className="text-sm">Initial rod temperature (K)<input className={inputLabel} type="number"
                            min="0" max="2000" step="1" value={heat.ambientTemperatureK}
                            onChange={event=>changeHeat("ambientTemperatureK",Number(event.target.value))}/></label>
                          <label className="text-sm">Center temperature (K)<input className={inputLabel} type="number"
                            min="0" max="2000" step="1" value={heat.centerTemperatureK}
                            onChange={event=>changeHeat("centerTemperatureK",Number(event.target.value))}/></label>
                        </>
                      )}
                    </div>
                    <button type="button" className={buttonClass+" bg-foreground text-background"} onClick={start}>Start / Recalculate</button>
                    <WorldLabTimeController run={currentRun} timeSeconds={timeSeconds} playing={playing}
                      rate={playbackRate} direction={playbackDirection} onDirectionChange={setPlaybackDirection}
                      timezoneDisplay={timezoneDisplay} onTimezoneDisplayChange={setTimezoneDisplay}
                      wallTimeUTC={new Date().toISOString()}
                      geodeticOrigin={project?.world.geodeticOrigin??null}
                      onTimeChange={setTimeSeconds} onPlayingChange={setPlaying}
                      onRateChange={setPlaybackRate}
                      onCheckpoint={checkpoint=>downloadJson("world-lab-time-checkpoint.json",checkpoint)}
                      onReplayExport={manifest=>downloadJson("world-lab-replay-manifest.json",manifest)}
                      onReplay={replayedRun=>{
                        setRuns(previous=>[...previous.filter(run=>run.id!==replayedRun.id),replayedRun]);
                        setRunId(replayedRun.id);setComparisonRunId("");setTimeSeconds(0);
                        setPlaying(false);setDirty(false);setModelKind(replayedRun.inputs.kind);
                      }}
                      onCreateBranch={branchReferenceRun}/>
                    {runs.length > 0 && (
                      <div className="mt-4 rounded-lg border border-border p-3 text-sm">
                        <label htmlFor="worldlab-run-history" className="block font-medium">
                          Open recorded run (local device)
                        </label>
                        <select id="worldlab-run-history" className={inputLabel} value={runId}
                          onChange={event=>{
                            const chosen=runs.find(run=>run.id===event.target.value);
                            if(!chosen)return;
                            setRunId(chosen.id);setComparisonRunId("");setTimeSeconds(0);
                            setPlaying(false);setDirty(false);setModelKind(chosen.inputs.kind);
                            if(chosen.inputs.kind==="damped-oscillator")setMechanical(chosen.inputs);
                            else if(chosen.inputs.kind==="rc-circuit")setCircuit(chosen.inputs);
                            else setHeat(chosen.inputs);
                          }}>
                          <option value="">Select a recorded run</option>
                          {runs.map((run,index)=><option key={run.id} value={run.id}>
                            {index+1}. {run.modelId}{run.assumedMassSource?" · assumed material":""}
                          </option>)}
                        </select>
                        {currentRun && compatibleRuns.length>0 && (
                          <>
                            <label htmlFor="worldlab-compare" className="mt-2 block font-medium">
                              Compare to run
                            </label>
                            <select id="worldlab-compare" className={inputLabel} value={comparisonRunId}
                              onChange={event=>setComparisonRunId(event.target.value)}>
                              <option value="">Choose an earlier run</option>
                              {compatibleRuns.map(run=><option key={run.id} value={run.id}>
                                {run.modelId}{run.assumedMassSource?" · assumed material":""} · {run.id.slice(0,8)}
                              </option>)}
                            </select>
                          </>
                        )}
                        <StudioNote>
                          Up to 20 recorded runs can be stored per project on this device.
                          Historical input values and assumptions are kept unchanged.
                          Cloud synchronization is not available; export JSON for an independent backup.
                        </StudioNote>
                        {currentRun && <button type="button" className={buttonClass + " mt-2"}
                          onClick={() => void deleteSelectedRun()}>Delete selected run</button>}
                      </div>
                    )}
                    {dirty && currentRun && <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">
                      Inputs have changed; the displayed run uses the old parameters. Press Start to calculate a new branch.
                    </p>}
                    {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
                    <p role="status" className="mt-3 text-sm">{message}</p>
                  </section>
                <section className="mb-3 rounded-xl border border-border p-3"
                  aria-label="Chemical reaction and temperature experiment">
                  <h3 className="text-sm font-semibold">Reaction heat</h3>
                  <StudioNote>
                    Invent a hypothetical reaction. Temperature changes its rate;
                    released reaction heat changes temperature. These are your assumptions,
                    not proven chemical identities or real safety predictions.
                  </StudioNote>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {([
                      ["initialReactantMol","Starting substance (mol)",0.001,10000,0.1],
                      ["preExponentialPerS","Assumed reaction factor (1/s)",0,100000,0.1],
                      ["activationEnergyJPerMol","Activation energy (J/mol)",0,200000,1000],
                      ["reactionHeatReleasedJPerMol","Heat released (+) or absorbed (−) (J/mol)",-1000000,1000000,1000],
                      ["heatCapacityJPerK","Total heat capacity (J/K)",1,1000000,50],
                      ["coolingConductanceWPerK","Cooling (W/K)",0,10000,1],
                      ["initialTemperatureK","Starting temperature (K)",200,1200,10],
                      ["ambientTemperatureK","Surrounding temperature (K)",200,1200,10],
                      ["externalHeatingW","External heating (+) or cooling (−) (W)",-10000,10000,10],
                    ] as const).map(([field,label,min,max,step])=>
                      <label key={field} className="text-xs">{label}
                        <input className={inputLabel} type="number" min={min} max={max}
                          step={step} aria-label={label} value={chemicalInput[field]}
                          onChange={e=>{
                            setChemicalPlaying(false);setChemicalRun(null);
                            setChemicalInput(p=>({...p,[field]:Number(e.target.value)}));
                          }}/>
                      </label>)}
                  </div>
                  <button type="button" className={buttonClass+" mt-2"}
                    onClick={calculateChemicalReaction}>Calculate reaction and temperature</button>
                  {chemicalRun&&chemicalSample&&<div className="mt-2 rounded-lg border border-border p-2 text-xs"
                    aria-label="Computed reaction rate and thermal energy">
                    <p>Time: {chemicalSample.timeSeconds.toFixed(3)} s</p>
                    <p>Conversion: {(100*chemicalSample.productFormedMol/
                      chemicalRun.input.initialReactantMol).toFixed(2)}%</p>
                    <p>Temperature: {chemicalSample.temperatureK.toFixed(3)} K</p>
                    <p>Reaction rate: {chemicalSample.reactionRateMolPerS.toExponential(3)} mol/s</p>
                    <p>Reaction thermal power: {chemicalSample.reactionPowerW.toFixed(3)} W</p>
                    <p>Stored heat change: {chemicalSample.storedThermalEnergyChangeJ.toFixed(4)} J</p>
                    <p>Energy balance residual: {chemicalSample.energyResidualJ.toExponential(3)} J</p>
                    <div className="mt-1 h-2 overflow-hidden rounded bg-slate-200"
                      role="img" aria-label="Computed fraction of assumed reactant converted">
                      <div className="h-full bg-blue-600" style={{
                        width:(100*chemicalSample.productFormedMol/
                          chemicalRun.input.initialReactantMol)+"%",
                      }}/>
                    </div>
                    <label className="mt-2 block">Explore reaction time
                      <input className="w-full" type="range" min={0}
                        max={chemicalRun.input.durationSeconds}
                        step={chemicalRun.solverStepSeconds} value={chemicalTime}
                        aria-label="Explore chemical time"
                        onChange={e=>{setChemicalPlaying(false);setChemicalTime(Number(e.target.value));}}/>
                    </label>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className={buttonClass}
                        onClick={()=>setChemicalPlaying(v=>!v)}>
                        {chemicalPlaying?"Pause reaction":"Play reaction"}
                      </button>
                      <button type="button" className={buttonClass} onClick={()=>{
                        setChemicalPlaying(false);setChemicalTime(t=>
                          Math.min(chemicalRun.input.durationSeconds,t+chemicalRun.solverStepSeconds));
                      }}>Step reaction</button>
                      <button type="button" className={buttonClass} onClick={()=>{
                        setChemicalPlaying(false);setChemicalTime(0);
                      }}>Reset reaction</button>
                      <button type="button" className={buttonClass}
                        onClick={()=>downloadJson("world-lab-hypothetical-reaction-evidence.json",chemicalRun)}>
                        Export reaction evidence
                      </button>
                    </div>
                    <StudioNote>{chemicalRun.validity}</StudioNote>
                  </div>}
                </section>
                <WorldLabElasticWavePanel project={project} onKeepEvidence={keepScientificEvidence}/>
                <WorldLabRadiationPanel project={project} onKeepEvidence={keepScientificEvidence}/>
                <WorldLabMaterialHeatPanel project={project}
                  onKeepEvidence={keepScientificEvidence}
                  onSample={(sample:MaterialHeatSample|null,run:MaterialHeatRun|null)=>{
                    const scene=sceneRef.current;
                    if(!scene||!sample||!run)return;
                    const items=[[run.firstEntityId,sample.firstTemperatureK],
                      [run.secondEntityId,sample.secondTemperatureK]] as const;
                    for(const [id,temperature] of items){
                      const material=scene.addedShapes.get(id)?.material;
                      if(material instanceof B.StandardMaterial){
                        const hot=Math.max(0,Math.min(1,(temperature-200)/1800));
                        material.diffuseColor=new B.Color3(0.2+0.75*hot,0.4+0.35*hot,
                          0.85-0.65*hot);
                      }
                    }
                  }}/>
                <WorldLabOpticsPanel project={project} mutateProject={mutateProject}
                  onKeepEvidence={keepScientificEvidence} onVisualize={drawOpticalReference}
                  onVisualizeRay={drawAuthoredOpticalTrace}/>
                <WorldLabGravityPanel project={project} onKeepEvidence={keepScientificEvidence}
                  remoteComputed={remoteJob?.status==="succeeded"&&
                    remoteJob.kind==="newton-gravity"&&remoteJob.result&&
                    typeof remoteJob.result==="object"&&"outcome" in remoteJob.result?
                    (remoteJob.result as {outcome:GravityRun}).outcome:null}
                  cloudEnabled={remoteJobsEnabled}
                  cloudBusy={remoteBusy}
                  remoteJobStatus={remoteJob?.kind==="newton-gravity"&&
                    remoteJob.projectId===project?.id&&remoteJob.projectRevision===project?.revision
                    ?remoteJob.status:null}
                  onRemote={config=>{void submitRemoteJob("newton-gravity",config);}}
                  onFrame={(frame:GravityFrame|null,bodies:readonly GravityBody[])=>{
                    const scene=sceneRef.current;
                    if(!scene)return;
                    for(let i=0;i<bodies.length;i++){
                      const mesh=scene.addedShapes.get(bodies[i].entityId);
                      if(mesh){
                        const pos=frame?.positionsM[i]??bodies[i].initialPositionM;
                        mesh.position.copyFromFloats(...pos);
                      }
                    }
                  }}/>
                <WorldLabDigitalLogicPanel project={project} mutateProject={mutateProject}
                  cloudConfigured={remoteJobsEnabled} cloudBusy={remoteBusy}
                  remoteJobStatus={remoteJob?.kind==="exhaustive-logic"&&
                    remoteJob.projectId===project?.id&&remoteJob.projectRevision===project?.revision
                    ?remoteJob.status:null}
                  onCloudVerify={()=>{void submitRemoteJob("exhaustive-logic");}}/>
                <WorldLabVehiclePanel project={project}/>
        </StudioGroup>
        <StudioGroup id="results">
                  <section className="rounded-xl border border-border p-4" aria-label="Computed observations">
                    <h2 className="text-lg font-semibold">Observations</h2>
                    <StudioNote>Physics Model / Computed · not measured · visual shapes are illustrative</StudioNote>
                    {sample && currentRun ? (
                      <>
                        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                          {currentRun.modelId === "damped-oscillator" ? (
                            <>
                              <div><dt>Position</dt><dd className="font-medium">{metric(sample.positionM, "m")}</dd></div>
                              <div><dt>Velocity</dt><dd className="font-medium">{metric(sample.velocityMPerS, "m/s")}</dd></div>
                              <div><dt>Mechanical energy</dt><dd className="font-medium">{metric(sample.mechanicalEnergyJ, "J")}</dd></div>
                            </>
                          ) : currentRun.modelId === "rc-circuit" ? (
                            <>
                              <div><dt>Capacitor voltage</dt><dd className="font-medium">{metric(sample.capacitorVoltageV, "V")}</dd></div>
                              <div><dt>Current</dt><dd className="font-medium">{metric(sample.currentA, "A")}</dd></div>
                              <div><dt>Resistor heating</dt><dd className="font-medium">{metric(sample.resistorHeatW, "W")}</dd></div>
                              <div><dt>Stored energy</dt><dd className="font-medium">{metric(sample.storedEnergyJ, "J")}</dd></div>
                            </>
                          ) : (
                            <>
                              <div><dt>Mean temperature</dt><dd className="font-medium">{metric(sample.meanTemperatureK,"K")}</dd></div>
                              <div><dt>Hottest cell</dt><dd className="font-medium">{metric(sample.maximumTemperatureK,"K")}</dd></div>
                              <div className="col-span-2"><dt>Internal field (from left to right)</dt>
                                <dd className="font-mono text-xs break-words">{sample.temperaturesK?.map(t=>t.toFixed(1)).join(", ") ?? "No computed field"}</dd>
                              </div>
                            </>
                          )}
                        </dl>
                        {currentRun.modelId === "heat-rod" && <p className="mt-2 text-xs">
                          Color scale: <span className="font-medium">blue = cooler, yellow = warmer</span>.
                          The 3D rod colors encode calculated temperatures, not visible thermal photons.
                          Every color is derived from the selected time sample; inspect numeric temperatures above.
                        </p>}
                        {trace && (
                          <figure className="mt-4" aria-label="Calculated scientific time trace">
                            <figcaption className="mb-1 text-sm font-medium">
                              {trace.label} over simulated time
                            </figcaption>
                            <svg viewBox="0 0 700 200" role="img" className="h-auto w-full max-w-full"
                              aria-label={trace.label+" ("+trace.unit+") between "+trace.minimum.toPrecision(4)+
                                " and "+trace.maximum.toPrecision(4)+" over "+
                                currentRun.time.simulatedDurationSeconds+" seconds"}>
                              <line x1={trace.x0} y1={trace.y1} x2={trace.x1} y2={trace.y1}
                                stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.5"/>
                              <line x1={trace.x0} y1={trace.y0} x2={trace.x0} y2={trace.y1}
                                stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.5"/>
                              <polyline points={trace.points} fill="none" stroke="#267F9C" strokeWidth="2.6"
                                strokeLinejoin="round" strokeLinecap="round"/>
                              <line x1={trace.x0+(trace.x1-trace.x0)*(timeSeconds/currentRun.time.simulatedDurationSeconds)}
                                y1={trace.y0}
                                x2={trace.x0+(trace.x1-trace.x0)*(timeSeconds/currentRun.time.simulatedDurationSeconds)}
                                y2={trace.y1} stroke="currentColor" strokeOpacity="0.8" strokeDasharray="4 4"/>
                              <text x={trace.x0} y="185" fontSize="13" fill="currentColor">0 s</text>
                              <text x={trace.x1} y="185" fontSize="13" fill="currentColor" textAnchor="end">
                                {currentRun.time.simulatedDurationSeconds} s
                              </text>
                            </svg>
                            <StudioNote>
                              {trace.label} ({trace.unit}): {trace.minimum.toPrecision(4)} to {trace.maximum.toPrecision(4)}.
                              Plotted {trace.samplesPlotted} recorded samples. Dashed line shows selected time.
                              This is computed state, not a measurement.
                            </StudioNote>
                          </figure>
                        )}
                        <p className="mt-3 text-xs">Model {currentRun.modelId} v{currentRun.modelVersion};
                          solver Δt {currentRun.time.solverStepSeconds.toPrecision(4)} s;
                          simulation date {currentRun.time.worldDateUTC}.</p>
                        {comparisonRun && comparedDifference!==null && trace && (
                          <div className="mt-3 rounded-lg border border-border p-3 text-sm"
                            aria-label="Experiment comparison">
                            <p className="font-medium">Difference at selected time</p>
                            <p>{trace.label}: current {metric(currentTraceValue as number,trace.unit)};
                              previous {metric(comparisonTraceValue as number,trace.unit)};
                              difference {metric(comparedDifference,trace.unit)}.</p>
                            <StudioNote>
                              Computed values sampled from each run's recorded solver steps.
                              Compare only the same model and duration; no measurement or interpolation.
                            </StudioNote>
                          </div>
                        )}
                        {currentRun.assumedMassSource && (
                          <div className="mt-2 rounded-lg border border-border p-3 text-xs" aria-label="Hypothetical material provenance">
                            <p className="font-medium">Derived from an invented solid · user-assumed</p>
                            <p>Object: {currentRun.assumedMassSource.entityName}; material: {currentRun.assumedMassSource.materialName}.</p>
                            <p>Volume {metric(currentRun.assumedMassSource.volumeM3,"m³")} ×
                              assumed density {metric(currentRun.assumedMassSource.assumedDensityKgM3,"kg/m³")} =
                              mass {metric(currentRun.assumedMassSource.derivedMassKg,"kg")}.</p>
                            <p>{currentRun.assumedMassSource.assumption}</p>
                          </div>
                        )}
                        <StudioNote>Valid only within: {currentRun.validity}</StudioNote>
                        <button type="button" className={buttonClass + " mt-3"}
                          onClick={() => downloadJson("world-lab-experiment.json", currentRun)}>Export recorded run JSON</button>
                      </>
                    ) : <p className="mt-3 text-sm">No model results yet. Press Start to run a calculation.</p>}
                  </section>
                <section className="mb-3 rounded-xl border border-border p-3"
                  aria-label="Recorded scientific evidence library">
                  <h3 className="text-sm font-semibold">Evidence</h3>
                  <StudioNote>
                    Gravity and material-contact results keep their original project
                    revision, hypothetical inputs and numerical trajectory. Save or
                    export the invention to preserve newly recorded experiments.
                  </StudioNote>
                  {scientificEvidence.length===0&&
                    <p className="mt-2 text-xs">No additional scientific records yet.</p>}
                  {scientificEvidence.map(record=>
                    <div key={record.id}
                      className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span>{record.kind==="newton-gravity"?"Gravity":record.kind==="interface-optics"?"Optics":"Material heat"} ·
                        revision {record.projectRevision} ·
                        {new Date(record.createdAt).toLocaleString()}</span>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={buttonClass}
                          onClick={()=>downloadJson("world-lab-"+record.kind+"-"+record.id+".json",
                            record.result)}>Export evidence</button>
                        <button type="button" className={buttonClass}
                          onClick={()=>{void discardScientificEvidence(record);}}>
                          Discard record
                        </button>
                      </div>
                    </div>)}
                </section>
        </StudioGroup>
      </StudioDrawer>
    </div>
  );
}
