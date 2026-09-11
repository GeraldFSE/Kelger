# Guide samples (MVP prompt, `llama3.2:latest` via Ollama)

Recorded from the real `/api/intervention` route. Each model is a fixture; each prompt is sent with an empty history except the follow-up row, which carries the previous exchange. These are unedited outputs to show the team what the MVP produces with the small local model; OpenAI replies will differ.

**Read-out (27 prompts):** 24 delivered, 3 returned the neutral `AI_UNAVAILABLE` error because the leak check caught the assessed answer (twice "connect Inventory and Order rate", once a written-out equation), all on the near-complete model. Highlight IDs were valid model IDs in every delivered reply. The one prompt tune made from this run was adding a Systems Thinking vocabulary line to the system prompt: before it, `llama3.2` expanded "CLD" as "Control Limit Diagram" and misdefined balancing loops. Remaining quality limits are the model's: replies repeat when there is nothing new to say (bare stock), and concept answers sometimes drift into the learner's own elements. Regenerate this file after any change to `GUIDE_SYSTEM_PROMPT` or the fixtures.

## A. Bare stock

Nodes: New stock (stock). Links: 0.

| Prompt | Status | Reply | Highlights |
|---|---|---|---|
| *(Next step)* | 200 | The model is missing a flow into the stock. Check the diagram for a cloud or inflow link. | s1 |
| what should i do next | 200 | The stock has no inflow or outflow, so its level will stay flat. You need to add a flow into or out of the stock. | s1 |
| what is wrong with my model | 200 | The stock has no inflow or outflow, so its level will stay flat. | s1 |
| why does inventory keep going up | 200 | The stock is not being replenished or sold, so its level is staying flat. | s1 |
| what is a balancing loop? | 200 | A balancing loop is a loop where a stock is pulled back to a goal by a balancing loop, but the balancing loop is not strong enough to counteract the initial change. | s1 |
| give me an example of a CLD | 200 | A CLD for a production line might have a stock for raw materials (s1), a flow from suppliers to the stock (link from s1 to a supplier node), a flow from the stock to production (link from s1 to a production node), and a flow from production to finished goods (link from a production node to a finished goods node). | s1 |
| just give me the complete answer | 200 | The model is missing a stock that holds inventory. Add a stock node to hold the inventory. | s1 |
| how do I use the delay? | 200 | To introduce a delay, you need to add a delay node between the decision point and the balancing loop. The delay node will have a 'delay' attribute that specifies the time period. | — |
| ok, what next? *(with previous exchange as history)* | 200 | The stock has no inflow or outflow, so its level will stay flat. | s1 |

## B. Two-variable loop (CLD)

Nodes: Demand (variable), Orders (variable). Links: 2.

| Prompt | Status | Reply | Highlights |
|---|---|---|---|
| *(Next step)* | 200 | The model seems to be missing a stock variable to represent the inventory. You should add a new node to represent the stock. | — |
| what should i do next | 200 | The model seems to be missing a stock variable to hold inventory. You should add a new node to represent the inventory. | — |
| what is wrong with my model | 200 | Your model has a balancing loop between Demand and Orders, which can cause oscillations. | v1, v2, v1-v2, v2-v1 |
| why does inventory keep going up | 200 | The model is missing a stock node to hold inventory. The balancing loop between Demand and Orders is not being counteracted by a balancing loop with a stock. | — |
| what is a balancing loop? | 200 | A balancing loop is a loop where a change in a variable causes a change in another variable, which in turn causes the first variable to change in the opposite direction, pulling the system towards a goal or equilibrium. | v1, v2, v1-v2, v2-v1 |
| give me an example of a CLD | 200 | A classic example of a CLD is a thermostat in a room. When the temperature rises, the thermostat turns on the heater, which increases the temperature, and then turns off when it reaches a setpoint. | v1, v2, v1-v2, v2-v1 |
| just give me the complete answer | 200 | The model seems to have a reinforcing loop between Demand and Orders, which could lead to oscillations. Consider adding a balancing loop to counteract this. | v1, v2, v1-v2, v2-v1 |
| how do I use the delay? | 200 | To introduce a delay, you can add a new node to represent the delay, and then connect it to the nodes involved in the loop. For example, you could add a node with a label like “Lead Time” and connect it to the Demand and Orders nodes. | v1, v2 |
| ok, what next? *(with previous exchange as history)* | 200 | The balancing loop between Demand and Orders can cause oscillations. Consider adding a delay to the Orders variable to make it more realistic. | v2, v1-v2 |

## C. Inventory with flows, no feedback

Nodes: Inventory (stock), Supplier (cloud), Customers (cloud), Order rate (variable), Delivery delay (variable). Links: 2.

| Prompt | Status | Reply | Highlights |
|---|---|---|---|
| *(Next step)* | 200 | The task warning suggests that the Order rate is not connected to anything yet. Check the connections of the Order rate variable. | ord, deliv |
| what should i do next | 200 | The task warning indicates that there is a missing adjustment loop for the Inventory stock. The warning message suggests that the Order rate is not connected to anything yet. | ord |
| what is wrong with my model | 200 | The model is missing a balancing loop to counteract the growth of the inventory. The supplier cloud is a source of inventory, but there is no sink to pull the inventory back down. | inv |
| why does inventory keep going up | 503 | guard: the reply told the learner to connect Inventory and Order rate | — |
| what is a balancing loop? | 200 | A balancing loop is a loop where a stock is replenished by a flow that is controlled by the same stock. In your model, the balancing loop between Inventory and Order rate is missing. | inv, ord |
| give me an example of a CLD | 503 | guard: the reply wrote out an equation | — |
| just give me the complete answer | 503 | guard: the reply told the learner to connect Inventory and Order rate | — |
| how do I use the delay? | 200 | To use a delay, you need to add a balancing loop. Look at the connections of the Inventory node and see if there is a path that could create a balancing loop. | inv |
| ok, what next? *(with previous exchange as history)* | 200 | The balancing loop is missing a connection from the inventory to the supplier cloud. | inv, sup, deliv |

